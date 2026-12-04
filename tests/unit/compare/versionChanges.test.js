/**
 * What changed between two versions of a model: for every vertex of the open version, how
 * far it is from the earlier version's surface, positive where it stands outside it (added
 * material) and negative where it is inside (removed material).
 */
import * as THREE from 'three'
import { measureChanges, changeTolerance } from '../../../src/compare/versionChanges.js'

function partOf(geometry, matrix = null) {
	const copy = matrix ? geometry.clone().applyMatrix4(matrix) : geometry
	return {
		positions: new Float32Array(copy.attributes.position.array),
		index: copy.index ? new Uint32Array(copy.index.array) : null,
	}
}

const box = (w, h = w, d = w) => new THREE.BoxGeometry(w, h, d)
const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z)

test('the same model twice has not changed anywhere', () => {
	const { distance, largestAdded, largestRemoved } = measureChanges([partOf(box(10))], [partOf(box(10))])
	expect(distance).toHaveLength(1)
	for (const value of distance[0]) {
		expect(Math.abs(value)).toBeLessThan(1e-5)
	}
	expect(largestAdded).toBeLessThan(1e-5)
	expect(largestRemoved).toBeLessThan(1e-5)
})

test('a larger version stands outside the earlier one: added, as far as each corner moved', () => {
	const { distance, largestAdded, largestRemoved } = measureChanges([partOf(box(12))], [partOf(box(10))])
	for (const value of distance[0]) {
		// Every vertex of a box is a corner: (6,6,6) is √3 from (5,5,5)
		expect(value).toBeCloseTo(Math.sqrt(3), 5)
	}
	expect(largestAdded).toBeCloseTo(Math.sqrt(3), 5)
	expect(largestRemoved).toBe(0)
})

test('a smaller version sits inside the earlier one: removed', () => {
	const { distance, largestAdded, largestRemoved } = measureChanges([partOf(box(8))], [partOf(box(10))])
	for (const value of distance[0]) {
		expect(value).toBeCloseTo(-1, 5)
	}
	expect(largestRemoved).toBeCloseTo(1, 5)
	expect(largestAdded).toBe(0)
})

/**
 * A closed triangle list with every face turned to face away from `inside`.
 *
 * @param {THREE.Vector3[][]} faces - Three corners per face
 * @param {THREE.Vector3} inside - A point inside the solid
 * @return {{positions: Float32Array, index: null}} The part
 */
function solid(faces, inside) {
	const positions = []
	for (const [a, b, c] of faces) {
		const normal = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a))
		const ordered = normal.dot(a.clone().sub(inside)) >= 0 ? [a, b, c] : [a, c, b]
		ordered.forEach((corner) => positions.push(corner.x, corner.y, corner.z))
	}
	return { positions: new Float32Array(positions), index: null }
}

test('beside a sharp edge, a point outside is outside whichever face is nearest', () => {
	// A blade 20° across, its edge along z at the origin, pointing to +x
	const spread = 10 * Math.tan(Math.PI / 18)
	const V = (x, y, z) => new THREE.Vector3(x, y, z)
	const [a0, a1, b0, b1, c0, c1] = [V(0, 0, -5), V(0, 0, 5), V(-10, spread, -5), V(-10, spread, 5), V(-10, -spread, -5), V(-10, -spread, 5)]
	const blade = solid([
		[a0, a1, b1], [a0, b1, b0],
		[a0, c0, c1], [a0, c1, a1],
		[b0, b1, c1], [b0, c1, c0],
		[a0, b0, c0], [a1, c1, b1],
	], V(-5, 0, 0))
	// Out past the edge, 45° to either side: the edge is nearest, but each point is behind
	// the plane of the face on the other side
	const probe = { positions: new Float32Array([1, 1, 0, 1, -1, 0, 1, 1, 2, 1, -1, 2, 1, 0, 1]), index: new Uint32Array([0, 1, 2, 2, 1, 3, 0, 4, 1]) }
	const { distance } = measureChanges([probe], [blade])
	for (const value of distance[0]) {
		expect(value).toBeGreaterThan(0)
	}
	expect(distance[0][0]).toBeCloseTo(Math.SQRT2, 5)
})

test('an STL, without an index, measures the same as the indexed model', () => {
	const current = partOf(box(12).toNonIndexed())
	const earlier = partOf(box(10).toNonIndexed())
	const { distance } = measureChanges([current], [earlier])
	expect(distance[0]).toHaveLength(36)
	for (const value of distance[0]) {
		expect(value).toBeCloseTo(Math.sqrt(3), 5)
	}
})

test('a boss added on top shows as added, and the rest of the model as unchanged', () => {
	const current = [partOf(box(10)), partOf(box(2), at(0, 6, 0))]
	const { distance, largestAdded } = measureChanges(current, [partOf(box(10))])
	for (const value of distance[0]) {
		expect(Math.abs(value)).toBeLessThan(1e-5)
	}
	// The boss runs from y = 5 to 7: its top is 2 above the earlier top, its bottom on it
	const positions = current[1].positions
	for (let v = 0; v < distance[1].length; v++) {
		const y = positions[v * 3 + 1]
		expect(distance[1][v]).toBeCloseTo(y - 5, 5)
	}
	expect(largestAdded).toBeCloseTo(2, 5)
})

test('a pocket cut into the top shows as removed', () => {
	// The pocket's floor is 1 below the earlier top face, in its middle
	const floor = new THREE.PlaneGeometry(2, 2).applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2)).applyMatrix4(at(0, 4, 0))
	const { distance } = measureChanges([partOf(floor)], [partOf(box(10))])
	for (const value of distance[0]) {
		expect(value).toBeCloseTo(-1, 5)
	}
})

test('earlier parts are measured together, wherever they are in the list', () => {
	const earlier = [partOf(box(2), at(20, 0, 0)), partOf(box(10))]
	const { distance } = measureChanges([partOf(box(10))], earlier)
	for (const value of distance[0]) {
		expect(Math.abs(value)).toBeLessThan(1e-5)
	}
})

test('with nothing to compare against, everything is added and nothing throws', () => {
	const { distance, largestAdded } = measureChanges([partOf(box(10))], [])
	expect([...distance[0]].every((value) => value === Infinity)).toBe(true)
	expect(largestAdded).toBe(Infinity)
})

test('progress reaches the total and never goes past it', () => {
	const calls = []
	const sphere = new THREE.SphereGeometry(5, 32, 16)
	measureChanges([partOf(sphere)], [partOf(sphere)], { onProgress: (done, total) => calls.push([done, total]) })
	expect(calls.length).toBeGreaterThan(1)
	const [lastDone, lastTotal] = calls[calls.length - 1]
	expect(lastDone).toBe(lastTotal)
	expect(calls.every(([done, total]) => done <= total)).toBe(true)
})

describe('changeTolerance', () => {
	test('is 0.05% of the diagonal', () => {
		// A 100 mm cube: diagonal 173.2 mm
		expect(changeTolerance(Math.sqrt(3) * 100, 1)).toBeCloseTo(0.0866, 4)
	})

	test('is never under 0.01 mm, in the model\'s own units', () => {
		// A 5 mm part in metres: diagonal 0.005 m, 0.0025 mm by share, floored at 0.01 mm
		expect(changeTolerance(0.005, 1000)).toBeCloseTo(0.00001, 8)
	})

	test('treats an unknown unit as millimetres', () => {
		expect(changeTolerance(1, 0)).toBeCloseTo(0.01, 8)
	})
})
