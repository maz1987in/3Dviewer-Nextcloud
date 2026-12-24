/**
 * What changed between two versions of a model: for every vertex of the open version, how
 * far it is from the earlier version's surface, positive where it stands outside it (added
 * material) and negative where it is inside (removed material).
 */
import * as THREE from 'three'
import { measureChanges, measureSurfaceChanges, changeTolerance } from '../../../src/compare/versionChanges.js'

function partOf(geometry, matrix = null) {
	const copy = matrix ? geometry.clone().applyMatrix4(matrix) : geometry
	return {
		positions: new Float32Array(copy.attributes.position.array),
		index: copy.index ? new Uint32Array(copy.index.array) : null,
	}
}

const box = (w, h = w, d = w) => new THREE.BoxGeometry(w, h, d)
const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z)

/** The changes at the model's own vertices, without those it was cut at (versionChangesSurface.test.js) */
const own = (values, part) => values.subarray(0, part.positions.length / 3)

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
	for (const value of own(distance[0], partOf(box(12)))) {
		// Every vertex of a box is a corner: (6,6,6) is √3 from (5,5,5)
		expect(value).toBeCloseTo(Math.sqrt(3), 5)
	}
	expect(largestAdded).toBeCloseTo(Math.sqrt(3), 5)
	expect(largestRemoved).toBe(0)
})

test('a smaller version sits inside the earlier one: removed', () => {
	const { distance, largestAdded, largestRemoved } = measureChanges([partOf(box(8))], [partOf(box(10))])
	for (const value of own(distance[0], partOf(box(8)))) {
		expect(value).toBeCloseTo(-1, 5)
	}
	// The earlier corner is √3 from the nearest of the open version, as when it grows
	expect(largestRemoved).toBeCloseTo(Math.sqrt(3), 5)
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
	expect(own(distance[0], current)).toHaveLength(36)
	for (const value of own(distance[0], current)) {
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
	for (let v = 0; v < positions.length / 3; v++) {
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

describe('measureSurfaceChanges: a scan\'s points against a mesh\'s surface', () => {
	const points = (...list) => new Float32Array(list.flat())
	const cube = (size = 10) => [partOf(box(size))]
	/** The points coloured each way, as [x, y, z, change] */
	const listed = ({ positions, change }) => [...change].map((value, i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], value])

	test('a size given is the tolerance, in the positions\' units, and none is the mesh\'s', () => {
		const near = points([5.3, 0, 0], [0, 0, 7])
		expect(measureSurfaceChanges(near, cube(), { millimetresPerUnit: 1 }).added.change).toHaveLength(2)
		const wide = measureSurfaceChanges(near, cube(), { millimetresPerUnit: 1, toleranceMm: 0.5 })
		expect(wide.tolerance).toBeCloseTo(0.5, 9)
		expect(listed(wide.added)).toEqual([[0, 0, 7, expect.closeTo(2, 5)]])
		// In inches, 0.5 mm is 0.5 / 25.4 of a unit
		expect(measureSurfaceChanges(near, cube(), { millimetresPerUnit: 25.4, toleranceMm: 0.5 }).tolerance).toBeCloseTo(0.5 / 25.4, 9)
		expect(measureSurfaceChanges(near, cube(), { millimetresPerUnit: 1, toleranceMm: -1 }).tolerance).toBe(changeTolerance(Math.sqrt(300), 1))
	})

	test('a far size given leaves out the points further than it, on both sides, and counts them', () => {
		// 1 and 2 off the faces, and the bench 40 under the cube; one inside 4 from the faces
		const list = points([6, 0, 0], [0, 0, 7], [0, 0, -45], [20, 20, -45], [1, 1, 1])
		const all = measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1 })
		expect(all.leftOut).toBe(0)
		expect(all.largestAdded).toBeCloseTo(Math.sqrt(15 * 15 + 15 * 15 + 40 * 40), 4)

		const near = measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1, farMm: 3 })
		expect(near.leftOut).toBe(3)
		expect(listed(near.added).map((row) => row[3])).toEqual([expect.closeTo(1, 5), expect.closeTo(2, 5)])
		expect(near.removed.change).toHaveLength(0)
		expect(near.largestAdded).toBeCloseTo(2, 5)
		expect(near.largestRemoved).toBe(0)
		// In inches, 50.8 mm is 2 units: the two points 1 and 2 off the faces are within it
		expect(measureSurfaceChanges(list, cube(), { millimetresPerUnit: 25.4, farMm: 50.8 }).leftOut).toBe(3)
		// None, 0 or less leaves none out
		expect(measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1, farMm: 0 }).leftOut).toBe(0)
		// With the mesh open, the same points are left out, the sides turned round
		const turned = measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1, farMm: 3, sign: -1 })
		expect(turned.leftOut).toBe(3)
		expect(turned.added.change).toHaveLength(0)
		expect(listed(turned.removed).map((row) => row[3])).toEqual([expect.closeTo(-1, 5), expect.closeTo(-2, 5)])
	})

	test('the points left out come back where they are, in order, to be drawn grey; none with no far size', () => {
		const list = points([6, 0, 0], [0, 0, -45], [0, 0, 7], [20, 20, -45])
		expect([...measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1, farMm: 3 }).far.positions]).toEqual([0, 0, -45, 20, 20, -45])
		expect(measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1, farMm: 3, sign: -1 }).far.positions).toHaveLength(6)
		expect(measureSurfaceChanges(list, cube(), { millimetresPerUnit: 1 }).far.positions).toHaveLength(0)
	})

	test('points on the surface are not coloured', () => {
		const result = measureSurfaceChanges(points([5, 0, 0], [0, -5, 1], [2, 3, 5], [-5, -5, -5]), cube())
		expect(result.added.change).toHaveLength(0)
		expect(result.removed.change).toHaveLength(0)
		expect(result.largestAdded).toBe(0)
		expect(result.largestRemoved).toBe(0)
	})

	test('a point outside is added and one inside removed, each as far as it is from the surface', () => {
		const result = measureSurfaceChanges(points([6, 0, 0], [0, -3, 1], [1, 1, 1]), cube())
		expect(listed(result.added)).toEqual([[6, 0, 0, expect.closeTo(1, 5)]])
		expect(listed(result.removed)).toEqual([[0, -3, 1, expect.closeTo(-2, 5)], [1, 1, 1, expect.closeTo(-4, 5)]])
		expect(result.largestAdded).toBeCloseTo(1, 5)
		expect(result.largestRemoved).toBeCloseTo(4, 5)
	})

	test('with the mesh open, the sign is turned round: a scanned point outside it is what it lacks', () => {
		const result = measureSurfaceChanges(points([6, 0, 0], [0, -3, 1]), cube(), { sign: -1 })
		expect(listed(result.removed)).toEqual([[6, 0, 0, expect.closeTo(-1, 5)]])
		expect(listed(result.added)).toEqual([[0, -3, 1, expect.closeTo(2, 5)]])
		expect(result.largestAdded).toBeCloseTo(2, 5)
		expect(result.largestRemoved).toBeCloseTo(1, 5)
	})

	test('points off a corner and an edge are outside', () => {
		const result = measureSurfaceChanges(points([6, 6, 6], [6, -6, 0]), cube())
		expect(listed(result.added).map((row) => row[3])).toEqual([expect.closeTo(Math.sqrt(3), 5), expect.closeTo(Math.sqrt(2), 5)])
		expect(result.removed.change).toHaveLength(0)
	})

	test('the tolerance is the mesh\'s, from its diagonal, however far the points reach', () => {
		// A 100-unit cube: diagonal 173.2, tolerance 0.0866 at a millimetre a unit
		const result = measureSurfaceChanges(points([50.05, 0, 0], [50.2, 0, 0], [5000, 0, 0]), cube(100), { millimetresPerUnit: 1 })
		expect(result.tolerance).toBeCloseTo(changeTolerance(Math.sqrt(3) * 100, 1), 6)
		expect(listed(result.added).map((row) => row[0])).toEqual([expect.closeTo(50.2, 4), 5000])
	})

	test('the floor of the tolerance is in millimetres', () => {
		// A 10 m cube in metres: 0.05 % of its diagonal is 8.7 mm
		const metres = measureSurfaceChanges(points([5.005, 0, 0]), cube(), { millimetresPerUnit: 1000 })
		expect(metres.tolerance).toBeCloseTo(changeTolerance(Math.sqrt(3) * 10, 1000), 8)
		expect(metres.added.change).toHaveLength(0)
	})

	test('the colours are at full strength from the 95th percentile on, so a few far points do not fade the rest', () => {
		const far = Array.from({ length: 100 }, (_, i) => [5 + (i + 1), 0, 0])
		const result = measureSurfaceChanges(points(...far), cube())
		expect(result.range).toBeCloseTo(95, 4)
		expect(result.largestAdded).toBeCloseTo(100, 4)
	})

	test('the range is never under four tolerances', () => {
		const result = measureSurfaceChanges(points([5.02, 0, 0]), cube())
		expect(result.range).toBeCloseTo(4 * result.tolerance, 8)
	})

	test('with no surface at all, every point is as far as can be', () => {
		const result = measureSurfaceChanges(points([1, 2, 3], [4, 5, 6]), [])
		expect([...result.added.change]).toEqual([Infinity, Infinity])
		expect(result.largestAdded).toBe(Infinity)
		expect(result.largestRemoved).toBe(0)
		const turned = measureSurfaceChanges(points([1, 2, 3]), [], { sign: -1 })
		expect([...turned.removed.change]).toEqual([-Infinity])
		expect(turned.largestRemoved).toBe(Infinity)
	})

	test('a point at the tolerance is coloured or not once, never leaving an empty place among those coloured', () => {
		// A point off the corner, whose distance a Float32Array rounds down: the tolerance is put
		// between the two, so the point is past it in full precision and within it once stored
		let e = 0
		let d = 0
		for (let x = 5.4; ; x += 1e-4) {
			e = Math.fround(x) - 5
			d = Math.hypot(e, e, e)
			if (Math.fround(d) < d) {
				break
			}
		}
		const tolerance = (d + Math.fround(d)) / 2
		const result = measureSurfaceChanges(points([5 + e, 5 + e, 5 + e], [7, 0, 0]), cube(), { millimetresPerUnit: 0.01 / tolerance })
		expect(result.tolerance).toBeGreaterThan(Math.fround(d))
		expect(result.tolerance).toBeLessThan(d)
		expect(listed(result.added)).toEqual([[7, 0, 0, expect.closeTo(2, 5)]])
	})

	test('progress reaches the total and never goes past it', () => {
		const calls = []
		const many = Array.from({ length: 500 }, (_, i) => [Math.cos(i), Math.sin(i), (i % 20) - 10])
		measureSurfaceChanges(points(...many), cube(), { onProgress: (done, total) => calls.push([done, total]) })
		expect(calls.length).toBeGreaterThan(1)
		const [lastDone, lastTotal] = calls[calls.length - 1]
		expect(lastDone).toBe(lastTotal)
		expect(calls.every(([done, total]) => done <= total)).toBe(true)
	})
})
