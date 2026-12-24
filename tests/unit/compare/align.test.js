/**
 * Aligning a compared model: where it fits the open one best, found by turning and moving it,
 * never by resizing it.
 */
import * as THREE from 'three'
import { alignPoints } from '../../../src/compare/align.js'
import { symmetricEigen } from '../../../src/compare/matrix3.js'
import { samplePointsWithNormals } from '../../../src/compare/samplePoints.js'

function random(seed) {
	let s = seed >>> 0
	return () => {
		s = (s + 0x6d2b79f5) >>> 0
		let t = s
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

// An L-shaped bracket with a tab, so no turn of it fits itself: boxes as [min, max]
const BRACKET = [
	[[0, 0, 0], [40, 20, 6]],
	[[0, 0, 6], [8, 20, 30]],
	[[30, 14, 6], [40, 20, 12]],
]

/**
 * Points on the surfaces of boxes, each face by its area.
 *
 * @param {Array} boxes - [min, max] each
 * @param {number} count - How many
 * @param {number} seed - The random seed
 * @param {function(number[]): boolean} [keep] - Which points to keep
 * @return {Float32Array} xyz per point
 */
function surface(boxes, count, seed, keep = () => true) {
	return surfaceWithNormals(boxes, count, seed, keep).points
}

/**
 * Points on the surfaces of boxes, with each point's face normal.
 *
 * @param {Array} boxes - [min, max] each
 * @param {number} count - How many
 * @param {number} seed - The random seed
 * @param {function(number[]): boolean} [keep] - Which points to keep
 * @return {{points: Float32Array, normals: Float32Array}} xyz per point, and its normal
 */
function surfaceWithNormals(boxes, count, seed, keep = () => true) {
	const next = random(seed)
	const faces = []
	for (const [min, max] of boxes) {
		for (let axis = 0; axis < 3; axis++) {
			const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
			const area = (max[u] - min[u]) * (max[v] - min[v])
			for (const side of [min[axis], max[axis]]) {
				faces.push({ axis, u, v, side, min, max, area })
			}
		}
	}
	const total = faces.reduce((sum, face) => sum + face.area, 0)
	const points = []
	const normals = []
	while (points.length < count * 3) {
		let pick = next() * total
		const face = faces.find((f) => (pick -= f.area) <= 0) ?? faces.at(-1)
		const p = [0, 0, 0]
		p[face.axis] = face.side
		p[face.u] = face.min[face.u] + next() * (face.max[face.u] - face.min[face.u])
		p[face.v] = face.min[face.v] + next() * (face.max[face.v] - face.min[face.v])
		if (keep(p)) {
			points.push(...p)
			const n = [0, 0, 0]
			n[face.axis] = face.side === face.min[face.axis] ? -1 : 1
			normals.push(...n)
		}
	}
	return { points: new Float32Array(points), normals: new Float32Array(normals) }
}

function moved(points, matrix, noise = 0, seed = 9) {
	const next = random(seed)
	const out = new Float32Array(points.length)
	const v = new THREE.Vector3()
	for (let i = 0; i < points.length; i += 3) {
		v.set(points[i], points[i + 1], points[i + 2]).applyMatrix4(matrix)
		out[i] = v.x + (next() - 0.5) * 2 * noise
		out[i + 1] = v.y + (next() - 0.5) * 2 * noise
		out[i + 2] = v.z + (next() - 0.5) * 2 * noise
	}
	return out
}

const TURN = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.4, -1.1, 2.3)).setPosition(100, -50, 20)
const CORNERS = [[0, 0, 0], [40, 20, 6], [8, 20, 30], [40, 14, 12], [20, 10, 3]]

/**
 * How far the corners land from where they belong, after `moved` then the fit's matrix.
 *
 * @param {number[]} matrix - The fit, column-major
 * @param {THREE.Matrix4} move - How the source was moved from the target
 * @return {number} The furthest
 */
function cornerError(matrix, move) {
	const fit = new THREE.Matrix4().fromArray(matrix).multiply(move)
	return Math.max(...CORNERS.map((corner) => new THREE.Vector3(...corner).applyMatrix4(fit).distanceTo(new THREE.Vector3(...corner))))
}

test('a model turned and moved is found again', () => {
	const target = surface(BRACKET, 3000, 1)
	const source = moved(surface(BRACKET, 3000, 2), TURN)
	const result = alignPoints(source, target)
	expect(result.refused).toBe(false)
	expect(cornerError(result.matrix, TURN)).toBeLessThan(0.8)
	expect(result.median).toBeLessThan(1)
	expect(result.inliers).toBeGreaterThan(0.9)
})

test('a model aligned to itself stays where it is', () => {
	const target = surface(BRACKET, 3000, 3)
	const source = surface(BRACKET, 3000, 4)
	const result = alignPoints(source, target)
	expect(cornerError(result.matrix, new THREE.Matrix4())).toBeLessThan(0.8)
})

test('a part of a model, two thirds of it, is aligned to the whole', () => {
	const target = surface(BRACKET, 4000, 5)
	const part = surface(BRACKET, 2500, 6, (p) => p[0] < 27)
	const result = alignPoints(moved(part, TURN), target)
	expect(result.refused).toBe(false)
	expect(cornerError(result.matrix, TURN)).toBeLessThan(0.8)
})

test('the whole of a model is aligned to a part of it, as a whole CAD model to a scan of half a part', () => {
	const part = surface(BRACKET, 2500, 14, (p) => p[0] < 15)
	const whole = surface(BRACKET, 4000, 15)
	const result = alignPoints(moved(whole, TURN), part)
	expect(result.refused).toBe(false)
	expect(cornerError(result.matrix, TURN)).toBeLessThan(0.8)
})

test('the gap shown is to the open model\'s surface, not to the nearest of its samples', () => {
	// A bracket ten times the size: 3,000 samples are millimetres apart on it
	const big = BRACKET.map((box) => box.map((corner) => corner.map((v) => v * 10)))
	const target = surfaceWithNormals(big, 3000, 16)
	const source = moved(surface(big, 3000, 17), TURN)
	const bySamples = alignPoints(source, target.points)
	const bySurface = alignPoints(source, target.points, { targetNormals: target.normals })
	expect(bySamples.median).toBeGreaterThan(2)
	expect(bySurface.median).toBeLessThan(bySamples.median / 4)
	expect(bySurface.refused).toBe(false)
})

test('two scans with noise are aligned', () => {
	const target = surface(BRACKET, 4000, 7)
	const source = moved(surface(BRACKET, 4000, 8), TURN, 0.2)
	const result = alignPoints(source, target)
	expect(cornerError(result.matrix, TURN)).toBeLessThan(0.8)
})

test('a model that is nothing like the open one is refused', () => {
	const target = surface(BRACKET, 3000, 10)
	// A ball the bracket's size: no curve of it lies on a flat face. (A thin post would: its
	// faces fit the bracket's, so it is a fit by the measure.)
	const next = random(11)
	const ball = new Float32Array(3000 * 3)
	for (let i = 0; i < 3000; i++) {
		const v = new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize().multiplyScalar(22)
		ball.set([v.x + 20, v.y + 10, v.z + 15], i * 3)
	}
	const result = alignPoints(ball, target)
	expect(result.refused).toBe(true)
})

test('progress is reported, in order, and ends at its total', () => {
	const onProgress = jest.fn()
	alignPoints(surface(BRACKET, 2000, 12), surface(BRACKET, 2000, 13), { onProgress })
	const calls = onProgress.mock.calls
	expect(calls.length).toBeGreaterThan(2)
	const [done, total] = calls.at(-1)
	expect(done).toBe(total)
	expect(calls.map(([d]) => d)).toEqual([...calls.map(([d]) => d)].sort((a, b) => a - b))
})

describe('round parts, whose turn only a small feature tells', () => {
	const pin = (radius, height, x, y, z) => {
		const geometry = new THREE.CylinderGeometry(radius, radius, height, 48)
		geometry.rotateX(Math.PI / 2)
		return geometry.translate(x, y, z + height / 2)
	}
	const block = (w, d, h, x, y, z) => new THREE.BoxGeometry(w, d, h).translate(x, y, z + h / 2)
	const plateWithHoles = (radius, depth, holes) => {
		const circle = (x, y, r) => Array.from({ length: 64 }, (_, i) => new THREE.Vector2(x + r * Math.cos(Math.PI * i / 32), y + r * Math.sin(Math.PI * i / 32)))
		const shape = new THREE.Shape(circle(0, 0, radius))
		holes.forEach(([x, y, r]) => shape.holes.push(new THREE.Path(circle(x, y, r))))
		return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
	}
	const bolts = Array.from({ length: 6 }, (_, i) => [35 * Math.cos(Math.PI * i / 3), 35 * Math.sin(Math.PI * i / 3), 4])
	/** The part's points as Align takes them; `seed` for the one and the other. */
	const sampled = (geometries, seed) => {
		const root = new THREE.Group()
		geometries.forEach((geometry) => root.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())))
		return samplePointsWithNormals(root, 10000, seed)
	}

	test.each([
		['a disc with one boss', [pin(50, 6, 0, 0, 0), pin(5, 8, 35, 0, 6)], 1, [0, 0, 0], 40],
		['a knob with a pointer', [pin(20, 15, 0, 0, 0), block(8, 1.5, 1, 14, 0, 15)], 1, [0, 0, 0], 109],
		// As good upside down: its middle is where it belongs either way
		['a flange with six holes', [plateWithHoles(50, 8, bolts)], 6, [0, 0, 4], 40],
	])('%s, turned and moved, is turned back', (name, geometries, folds, middle, angle) => {
		const target = sampled(geometries, 2)
		const source = sampled(geometries, 1)
		const move = new THREE.Matrix4().makeRotationZ(THREE.MathUtils.degToRad(angle)).setPosition(120, -40, 15)
		const result = alignPoints(moved(source.points, move), target.points, { targetNormals: target.normals, sourceNormals: moved(source.normals, new THREE.Matrix4().extractRotation(move)) })

		const left = new THREE.Matrix4().fromArray(result.matrix).multiply(move)
		const x = new THREE.Vector3(1, 0, 0).transformDirection(left)
		const fold = 360 / folds
		const turned = THREE.MathUtils.radToDeg(Math.atan2(x.y, x.x))
		expect(Math.abs(turned - Math.round(turned / fold) * fold)).toBeLessThan(0.2)
		expect(Math.abs(x.z)).toBeLessThan(0.004)
		expect(new THREE.Vector3(...middle).applyMatrix4(left).distanceTo(new THREE.Vector3(...middle))).toBeLessThan(0.1)
		expect(result.refused).toBe(false)
		// Nearly every point lies on the other, as the figure beside the median says
		expect(result.most).toBeLessThan(0.1)
	})

	test('a part that fits as well turned is left as it is', () => {
		const flange = [plateWithHoles(50, 8, bolts)]
		const [target, source] = [sampled(flange, 2), sampled(flange, 1)]
		const { matrix } = alignPoints(source.points, target.points, { targetNormals: target.normals, sourceNormals: source.normals })
		new THREE.Matrix4().toArray().forEach((value, i) => expect(Math.abs(matrix[i] - value)).toBeLessThan(0.02))
	})

	test('a part that differs says so in the figure for nearly all its points, not in the median', () => {
		const disc = [pin(50, 6, 0, 0, 0)]
		const target = sampled(disc, 2)
		const source = sampled([...disc, pin(12, 8, 30, 0, 6)], 1)
		const result = alignPoints(source.points, target.points, { targetNormals: target.normals, sourceNormals: source.normals })
		expect(result.median).toBeLessThan(0.1)
		expect(result.most).toBeGreaterThan(1)
	})
})

test('eigen pairs of a symmetric matrix', () => {
	const m = [[4, 1, 0], [1, 3, 1], [0, 1, 2]]
	const { values, vectors } = symmetricEigen(m)
	expect(values[0]).toBeGreaterThanOrEqual(values[1])
	expect(values[1]).toBeGreaterThanOrEqual(values[2])
	values.forEach((value, k) => {
		const v = vectors.map((row) => row[k])
		const mv = m.map((row) => row.reduce((sum, x, j) => sum + x * v[j], 0))
		mv.forEach((x, i) => expect(x).toBeCloseTo(value * v[i], 8))
	})
})
