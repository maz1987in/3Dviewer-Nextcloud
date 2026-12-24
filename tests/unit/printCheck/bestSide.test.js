/**
 * The side Print check lays a model on when asked for its best: the flat side with the least
 * overhang, by the rule the card's share uses, and of equal ones the one resting on most.
 */
import * as THREE from 'three'
import { bestSide, flatSides } from '../../../src/printCheck/bestSide.js'
import { overhangAreas, measureSurface } from '../../../src/printCheck/surfaceMeasures.js'
import { bedAxes } from '../../../src/printCheck/buildVolume.js'

const AXES = (() => {
	const { up, width, depth } = bedAxes('y')
	return { up: up.toArray(), width: width.toArray(), depth: depth.toArray() }
})()
const REQUEST = { axes: AXES, thresholdDeg: 45, bedEpsilon: 0.01 }

/** A box from `min` to `max` as a surface part, its faces wound outward */
function box(min, max) {
	const geometry = new THREE.BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2])
	geometry.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2)
	return { positions: Float32Array.from(geometry.attributes.position.array), index: Uint32Array.from(geometry.index.array), surface: true }
}

/** A matrix turning about `axis` by `angle`, as 16 numbers */
const turned = (axis, angle) => new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...axis).normalize(), angle).toArray()
const IDENTITY = new THREE.Matrix4().toArray()

// An L bracket: a 40 × 4 × 20 back, and a 4 × 30 × 20 wall on it
const BRACKET = [box([0, 0, 0], [40, 4, 20]), box([0, 0, 0], [4, 30, 20])]

/** The overhang `overhangAreas` measures once the model is laid with `down` pointing down */
function measuredLaid(parts, matrices, down) {
	const turn = new THREE.Matrix4().makeRotationFromQuaternion(
		new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...down).normalize(), new THREE.Vector3(0, -1, 0)))
	const laid = matrices.map((m) => turn.clone().multiply(new THREE.Matrix4().fromArray(m)).toArray())
	let bed = Infinity
	parts.forEach((part, i) => {
		const m = new THREE.Matrix4().fromArray(laid[i])
		for (let v = 0; v < part.positions.length; v += 3) {
			bed = Math.min(bed, new THREE.Vector3().fromArray(part.positions, v).applyMatrix4(m).y)
		}
	})
	return overhangAreas(parts, laid, [0, 1, 0], 45, bed, 0.01).overhangArea
}

const close = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-6)

test('a bracket on its side is laid on its long flat back', () => {
	// Turned a quarter about Z: the back stands up and the wall juts out over the bed
	const matrices = BRACKET.map(() => turned([0, 0, 1], -Math.PI / 2))
	const backDown = new THREE.Vector3(0, -1, 0).applyMatrix4(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 0, 1), -Math.PI / 2))

	const result = bestSide(BRACKET, { ...REQUEST, matrices })

	expect(result.better).toBe(true)
	expect(close(result.down, backDown.toArray())).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
	expect(result.current.overhangArea).toBeGreaterThan(0)
})

test('a cube lying on a face is already on its best side', () => {
	const cube = [box([0, 0, 0], [10, 10, 10])]

	const result = bestSide(cube, { ...REQUEST, matrices: [IDENTITY] })

	expect(result.better).toBe(false)
	expect(close(result.down, [0, -1, 0])).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
})

test('of sides with no overhang, the one resting on the most area wins: a plate is laid flat', () => {
	// A 40 × 2 × 40 plate stood on an edge: no overhang, but only 80 mm² on the bed
	const plate = [box([0, 0, 0], [40, 2, 40])]
	const matrices = [turned([1, 0, 0], Math.PI / 2)]

	const result = bestSide(plate, { ...REQUEST, matrices })

	expect(result.better).toBe(true)
	expect(Math.abs(result.down[1])).toBeLessThan(1e-6)
	expect(result.contactArea).toBeCloseTo(1600, 3)
	expect(result.current.contactArea).toBeCloseTo(80, 3)
})

test('the overhang told for the side chosen is what the card measures once laid so', () => {
	const matrices = BRACKET.map(() => turned([1, 1, 0], 2.1))

	const result = bestSide(BRACKET, { ...REQUEST, matrices })

	expect(result.overhangArea).toBeCloseTo(measuredLaid(BRACKET, matrices, result.down), 6)
	expect(result.current.overhangArea).toBeCloseTo(measuredLaid(BRACKET, matrices, [0, -1, 0]), 6)
	expect(result.overhangArea).toBeLessThanOrEqual(result.current.overhangArea)
	expect(result.totalArea).toBeGreaterThan(0)
})

test('each part is taken where its own matrix puts it', () => {
	// The wall as its own part, moved up so the bracket is whole only with its matrix
	const parts = [box([0, 0, 0], [40, 4, 20]), box([0, -10, 0], [4, 20, 20])]
	const lift = new THREE.Matrix4().makeTranslation(0, 10, 0)
	const turn = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 0, 1), -Math.PI / 2)
	const matrices = [turn.toArray(), turn.clone().multiply(lift).toArray()]

	const result = bestSide(parts, { ...REQUEST, matrices })

	expect(close(result.down, new THREE.Vector3(0, -1, 0).applyMatrix4(turn).toArray())).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
})

test('a model with no surface has no side to choose', () => {
	const result = bestSide([{ positions: new Float32Array(9), index: null, surface: false }], { ...REQUEST, matrices: [IDENTITY] })

	expect(result.better).toBe(false)
	expect(result.totalArea).toBe(0)
})

describe('what the card shows after the lay', () => {
	/** The card's measurement with the model as it is */
	const card = (parts, matrices, request = REQUEST) => measureSurface(parts, { ...request, matrices })
	/** The card's measurement once laid with `down` pointing at the bed */
	const cardLaid = (parts, matrices, down, request) => {
		const turn = new THREE.Matrix4().makeRotationFromQuaternion(
			new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...down).normalize(), new THREE.Vector3(0, -1, 0)))
		return card(parts, matrices.map((m) => turn.clone().multiply(new THREE.Matrix4().fromArray(m)).toArray()), request)
	}
	/** The score agrees with the card, before and after, and the lay never shows more overhang */
	const agrees = (parts, matrices, request = REQUEST) => {
		const result = bestSide(parts, { ...request, matrices })
		const now = card(parts, matrices, request).overhangArea
		const after = cardLaid(parts, matrices, result.down, request).overhangArea
		expect(result.current.overhangArea).toBeCloseTo(now, 6)
		expect(result.overhangArea).toBeCloseTo(after, 6)
		expect(after).toBeLessThanOrEqual(now + 1e-9)
		return result
	}

	test('a base tilted by half a degree is tried as a side, and the model is laid flat on it', () => {
		// A plate with a boss on it, tilted: most of its base is lifted off the bed
		const parts = [box([0, 0, 0], [100, 10, 100]), box([40, 10, 40], [60, 40, 60])]
		const tilt = turned([1, 0, 0], 0.5 * Math.PI / 180)
		const matrices = parts.map(() => tilt)
		const base = new THREE.Vector3(0, -1, 0).applyMatrix4(new THREE.Matrix4().fromArray(tilt))

		const result = agrees(parts, matrices)

		expect(result.better).toBe(true)
		expect(new THREE.Vector3(...result.down).dot(base)).toBeGreaterThan(Math.cos(1e-6))
	})

	test('the bed is the card\'s: the lowest of every vertex, a stray one too, and none that is not a number', () => {
		const plate = box([0, 0, 0], [40, 2, 40])
		// A triangle of no area, one corner 3 below the plate's broad face
		const stray = { positions: Float32Array.from([10, 0, 10, 10, 0, 10, 10, -3, 10]), index: null, surface: true }
		const nan = { positions: Float32Array.from([NaN, 0, 0, 1, 1, 1]), index: null, surface: false }
		agrees([plate, stray, nan], [0, 1, 2].map(() => turned([1, 0, 0], Math.PI / 2)))

		const cube = bestSide([box([0, 0, 0], [10, 10, 10]), nan], { ...REQUEST, matrices: [IDENTITY, IDENTITY] })
		expect(cube.better).toBe(false)
		expect(cube.overhangArea).toBeCloseTo(0, 9)
	})

	test('a face at exactly the overhang angle is judged as the card judges it', () => {
		// A bar with a 45° chamfer along a bottom edge
		const shape = new THREE.Shape([[3.7, 0], [20, 0], [20, 20], [0, 20], [0, 3.7]].map(([x, y]) => new THREE.Vector2(x, y)))
		const geometry = new THREE.ExtrudeGeometry(shape, { depth: 100, bevelEnabled: false })
		const bar = { positions: Float32Array.from(geometry.attributes.position.array), index: null, surface: true }

		agrees([bar], [IDENTITY])
		agrees([bar], [turned([0, 0, 1], Math.PI / 2)])
	})

	test('a side resting on more is not chosen when it overhangs more than the way the model lies', () => {
		// A plate on its edge with a small cube on one face: lying flat, the cube's underside
		// overhangs a little
		const parts = [box([0, 0, 0], [10, 100, 100]), box([10, 47, 47], [16, 53, 53])]

		agrees(parts, [IDENTITY, IDENTITY])
	})

	test('a model with no flat side is not turned to one that overhangs more', () => {
		// A UV sphere: its rings are its "flat sides", each resting on a little more
		const positions = []
		const point = (i, j) => {
			const theta = Math.PI * j / 64
			const phi = 2 * Math.PI * i / 128
			return [50 * Math.sin(theta) * Math.cos(phi), 50 * Math.cos(theta), 50 * Math.sin(theta) * Math.sin(phi)]
		}
		for (let j = 0; j < 64; j++) {
			for (let i = 0; i < 128; i++) {
				const [a, b, c, d] = [point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1)]
				if (j > 0) positions.push(...a, ...b, ...c)
				if (j < 63) positions.push(...a, ...c, ...d)
			}
		}

		agrees([{ positions: Float32Array.from(positions), index: null, surface: true }], [IDENTITY], { ...REQUEST, bedEpsilon: 0.05 })
	})
})

describe('the flat sides tried', () => {
	const triangles = (rows) => ({
		normals: new Float32Array(rows.flatMap(([x, y, z]) => [x, y, z])),
		areas: new Float32Array(rows.map(([, , , area]) => area)),
		count: rows.length,
	})
	const deg = Math.PI / 180

	test('a side facing straight along -x is one side, whichever side of ±180° its triangles round to', () => {
		const sides = flatSides(triangles([
			[Math.cos(179.9 * deg), Math.sin(179.9 * deg), 0, 1],
			[Math.cos(-179.9 * deg), Math.sin(-179.9 * deg), 0, 1],
			[-1, -0, 0, 1],
			[0, 1, 0, 2.5],
		]), 24)
		expect(sides).toHaveLength(2)
		// Its three triangles together outweigh the other side's area
		expect(sides[0][0]).toBeCloseTo(-1, 5)
	})
})

test('a bracket mirrored by its transform is laid on the same side as one that is not', () => {
	const stood = new THREE.Matrix4().makeRotationZ(-Math.PI / 2)
	const mirrored = BRACKET.map(() => new THREE.Matrix4().makeScale(1, 1, -1).multiply(stood).toArray())

	const result = bestSide(BRACKET, { ...REQUEST, matrices: mirrored })
	const plain = bestSide(BRACKET, { ...REQUEST, matrices: BRACKET.map(() => stood.toArray()) })

	expect(result.better).toBe(true)
	expect(close(result.down, plain.down)).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
	expect(result.current.overhangArea).toBeCloseTo(plain.current.overhangArea, 6)
})
