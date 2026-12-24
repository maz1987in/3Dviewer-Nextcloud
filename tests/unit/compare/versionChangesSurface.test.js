/**
 * What changed between two versions of a CAD part, whose flat faces have no vertices but at
 * their corners: a hole drilled, filled, widened or moved, a boss or a whole part taken away, a
 * plate made thinner. Every vertex of the open version then lies on the earlier surface, so the
 * faces between them are measured too, and the earlier surface against the open one.
 */
import * as THREE from 'three'
import { measureChanges, changeTolerance } from '../../../src/compare/versionChanges.js'

const partOf = (geometry) => ({
	positions: new Float32Array(geometry.attributes.position.array),
	index: geometry.index ? new Uint32Array(geometry.index.array) : null,
})

/**
 * A plate of 100 x 60, its corner at the origin, with round holes through it.
 *
 * @param {number} thickness - Along z
 * @param {number[][]} [holes] - x, y and radius of each
 * @param {number} [segments] - How many sides each hole has
 * @return {object} The part
 */
function plate(thickness, holes = [], segments = 32) {
	const shape = new THREE.Shape([[0, 0], [100, 0], [100, 60], [0, 60]].map(([x, y]) => new THREE.Vector2(x, y)))
	for (const [x, y, radius] of holes) {
		shape.holes.push(new THREE.Path(Array.from({ length: segments }, (_, i) => {
			const angle = (2 * Math.PI * i) / segments
			return new THREE.Vector2(x + radius * Math.cos(angle), y + radius * Math.sin(angle))
		})))
	}
	return partOf(new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }))
}

/** A round pin standing on the plate's top. */
const boss = (x, y, radius, height, top) => {
	const pin = new THREE.CylinderGeometry(radius, radius, height, 32)
	pin.rotateX(Math.PI / 2)
	pin.translate(x, y, top + height / 2)
	return partOf(pin)
}

const TOLERANCE = changeTolerance(Math.hypot(100, 60, 10), 1)
const changesOf = (current, earlier, tolerance = TOLERANCE) => measureChanges(current, earlier, { tolerance })

/** Where the change is drawn beyond the tolerance, in the earlier surface: the box of those points. */
function goneBox({ gone }) {
	const box = new THREE.Box3()
	gone.change.forEach((value, v) => {
		if (Math.abs(value) > TOLERANCE) {
			box.expandByPoint(new THREE.Vector3().fromArray(gone.positions, v * 3))
		}
	})
	return box
}

test('a hole drilled through is material removed, on its wall and where the face was', () => {
	const result = changesOf([plate(10, [[50, 30, 10]])], [plate(10)])
	// The middle of the hole is 10 from its edge
	expect(result.largestRemoved).toBeGreaterThan(9.5)
	expect(result.largestRemoved).toBeLessThanOrEqual(10.01)
	expect(result.largestAdded).toBeLessThan(TOLERANCE)
	// The wall, halfway through the plate, is 5 from both faces
	expect(Math.min(...result.distance[0])).toBeCloseTo(-5, 1)
	const box = goneBox(result)
	expect(box.min.x).toBeGreaterThan(39.9)
	expect(box.max.x).toBeLessThan(60.1)
})

test('a hole filled in is material added', () => {
	const result = changesOf([plate(10)], [plate(10, [[50, 30, 10]])])
	expect(result.largestAdded).toBeGreaterThan(9.5)
	expect(result.largestRemoved).toBeLessThan(TOLERANCE)
	expect(Math.max(...result.distance[0])).toBeGreaterThan(9.5)
})

test.each([
	['a hole 0.4 wider', [[50, 30, 10.2]], [[50, 30, 10]], 0.2, 0],
	['a hole 0.4 narrower', [[50, 30, 10]], [[50, 30, 10.2]], 0, 0.2],
	// Its wall, halfway through the plate, is 5 from the faces
	['a small hole drilled', [[20, 12, 0.6]], [], 5, 0],
])('%s is seen', (name, open, earlier, removed, added) => {
	const result = changesOf([plate(10, open)], [plate(10, earlier)])
	for (const [largest, expected] of [[result.largestRemoved, removed], [result.largestAdded, added]]) {
		if (expected === 0) {
			expect(largest).toBeLessThan(TOLERANCE)
		} else {
			expect(largest).toBeGreaterThan(expected * 0.8)
			expect(largest).toBeLessThan(expected * 1.05)
		}
	}
})

test('a hole moved is removed in the one place and added in the other', () => {
	const result = changesOf([plate(10, [[70, 30, 10]])], [plate(10, [[40, 30, 10]])])
	expect(result.largestAdded).toBeGreaterThan(9)
	expect(result.largestRemoved).toBeGreaterThan(9)
})

test('a hole through a sheet far thinner than a face is long is seen on the wall', () => {
	const result = changesOf([plate(0.4, [[50, 30, 10]])], [plate(0.4)])
	expect(Math.min(...result.distance[0])).toBeCloseTo(-0.2, 2)
})

test('a plate made thinner is removed, by as much', () => {
	const result = changesOf([plate(8)], [plate(10)])
	expect(result.largestRemoved).toBeCloseTo(2, 3)
	expect(result.largestAdded).toBeLessThan(TOLERANCE)
	expect(goneBox(result).max.z).toBeCloseTo(10, 5)
})

test('a boss taken away is removed, and is what is drawn', () => {
	const result = changesOf([plate(10)], [plate(10), boss(50, 30, 5, 20, 10)])
	expect(result.largestRemoved).toBeCloseTo(20, 1)
	expect(result.largestAdded).toBeLessThan(TOLERANCE)
	const box = goneBox(result)
	expect(box.max.z).toBeCloseTo(30, 4)
	expect(box.min.x).toBeCloseTo(45, 1)
	expect(box.max.x).toBeCloseTo(55, 1)
})

test('a whole part taken away is removed', () => {
	const apart = plate(10)
	for (let i = 0; i < apart.positions.length; i += 3) {
		apart.positions[i] += 150
	}
	const result = changesOf([plate(10)], [plate(10), apart])
	expect(result.largestRemoved).toBeCloseTo(150, 0)
	expect(result.distance[0].every((value) => Math.abs(value) < TOLERANCE)).toBe(true)
	expect(goneBox(result).min.x).toBeCloseTo(150, 4)
})

test('the same part written twice, its flat faces cut into other triangles, is unchanged, and nothing is drawn', () => {
	const holes = [[50, 30, 10], [15, 15, 3]]
	const other = plate(10, holes)
	// Turned about the plate's middle and back: the same faces, triangles elsewhere
	const turned = new THREE.BufferGeometry()
	turned.setAttribute('position', new THREE.BufferAttribute(plate(10, [[50, 30, 10], [85, 45, 3]]).positions, 3))
	turned.rotateZ(Math.PI).translate(100, 60, 0)
	for (const earlier of [other, partOf(turned)]) {
		const result = changesOf([plate(10, holes)], [earlier])
		expect(result.largestAdded).toBeLessThan(TOLERANCE)
		expect(result.largestRemoved).toBeLessThan(TOLERANCE)
		expect(result.gone).toBeNull()
	}
})

test('a curve cut into other triangles finely enough is unchanged both ways', () => {
	const round = (segments) => partOf(new THREE.SphereGeometry(20, segments, segments / 2))
	const result = changesOf([round(180)], [round(144)], changeTolerance(Math.hypot(40, 40, 40), 1))
	expect(Math.max(result.largestAdded, result.largestRemoved)).toBeLessThan(changeTolerance(Math.hypot(40, 40, 40), 1))
})

test('a part cut finer says how: each new vertex halfway between two before it, the faces of each triangle together', () => {
	const open = plate(10, [[50, 30, 10]])
	const { cut: [cut], distance: [distance] } = changesOf([open], [plate(10)])
	const own = open.positions.length / 3
	const count = own + cut.parents.length / 2
	expect(distance).toHaveLength(count)
	const positions = new Float32Array(count * 3)
	positions.set(open.positions)
	for (let v = own; v < count; v++) {
		const [a, b] = cut.parents.subarray((v - own) * 2, (v - own) * 2 + 2)
		expect(a).toBeLessThan(v)
		expect(b).toBeLessThan(v)
		for (let k = 0; k < 3; k++) {
			positions[v * 3 + k] = (positions[a * 3 + k] + positions[b * 3 + k]) / 2
		}
	}
	const corner = (v) => new THREE.Vector3().fromArray(positions, v * 3)
	const faces = own / 3
	expect(cut.starts).toHaveLength(faces + 1)
	expect(cut.starts[faces]).toBe(cut.index.length / 3)
	for (let face = 0; face < faces; face++) {
		const whole = new THREE.Triangle(corner(face * 3), corner(face * 3 + 1), corner(face * 3 + 2))
		let area = 0
		for (let t = cut.starts[face]; t < cut.starts[face + 1]; t++) {
			const piece = new THREE.Triangle(...[0, 1, 2].map((k) => corner(cut.index[t * 3 + k])))
			area += piece.getArea()
			if (piece.getArea() > 1e-3) {
				expect(piece.getNormal(new THREE.Vector3()).dot(whole.getNormal(new THREE.Vector3()))).toBeCloseTo(1, 3)
			}
		}
		expect(area).toBeCloseTo(whole.getArea(), 1)
	}
})

test('with nothing left of the earlier version, all of it is removed', () => {
	const result = changesOf([{ positions: new Float32Array(0), index: null }], [plate(10)])
	expect(result.largestRemoved).toBe(Infinity)
	expect(result.largestAdded).toBe(0)
	expect(result.gone.change.every((value) => value === -Infinity)).toBe(true)
})

test('a model of many small triangles is measured at its vertices, not cut up', () => {
	const dense = partOf(new THREE.PlaneGeometry(100, 100, 700, 700))
	const { cut, distance } = measureChanges([dense], [dense], { tolerance: 0.05 })
	expect(cut).toEqual([null])
	expect(distance[0]).toHaveLength(701 * 701)
})
