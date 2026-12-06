/**
 * What changed between two scans: points of the open scan with nothing near them in the
 * earlier one (added), and points of the earlier scan with nothing near them in the open one
 * (removed).
 */
import { measureCloudChanges } from '../../../src/compare/cloudChanges.js'

// A square of points on the plane z, `n` a side, `spacing` apart, starting at `offset`
function plane(n, spacing, { offset = 0, z = 0 } = {}) {
	const values = []
	for (let i = 0; i < n; i++) {
		for (let j = 0; j < n; j++) {
			values.push(offset + i * spacing, offset + j * spacing, z)
		}
	}
	return values
}

const join = (...lists) => new Float32Array(lists.flat())

// Points as sorted triples: the measurement gives them back in its own order
const triples = (positions) => {
	const list = []
	for (let i = 0; i < positions.length; i += 3) {
		list.push([positions[i], positions[i + 1], positions[i + 2]])
	}
	return list.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
}

test('the same surface sampled at other points has not changed', () => {
	const open = join(plane(40, 0.1))
	const earlier = join(plane(40, 0.1, { offset: 0.05 }))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(result.added.positions).toHaveLength(0)
	expect(result.removed.positions).toHaveLength(0)
	expect(result.largestAdded).toBeLessThanOrEqual(result.tolerance)
	expect(result.largestRemoved).toBeLessThanOrEqual(result.tolerance)
})

test('points with nothing near them in the earlier scan are added, as far as the nearest earlier point', () => {
	const block = plane(5, 0.1, { z: 2 })
	const open = join(plane(40, 0.1), block)
	const earlier = join(plane(40, 0.1))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(triples(result.added.positions)).toEqual(triples(new Float32Array(block)))
	for (const change of result.added.change) {
		expect(change).toBeCloseTo(2, 5)
	}
	expect(result.largestAdded).toBeCloseTo(2, 5)
	expect(result.removed.positions).toHaveLength(0)
	expect(result.largestRemoved).toBeLessThanOrEqual(result.tolerance)
})

test('points of the earlier scan with nothing near them now are removed, where they were', () => {
	const gone = plane(4, 0.1, { z: -1.5 })
	const open = join(plane(40, 0.1))
	const earlier = join(plane(40, 0.1), gone)
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(triples(result.removed.positions)).toEqual(triples(new Float32Array(gone)))
	for (const change of result.removed.change) {
		expect(change).toBeCloseTo(-1.5, 5)
	}
	expect(result.largestRemoved).toBeCloseTo(1.5, 5)
	expect(result.added.positions).toHaveLength(0)
})

test('the tolerance is three times the spacing of the sparser scan, when that is more than the mesh tolerance', () => {
	const open = join(plane(20, 0.5))
	const earlier = join(plane(40, 0.25))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(result.tolerance).toBeCloseTo(1.5, 5)
})

test('the mesh tolerance holds when the points are dense', () => {
	// 10 m across, points 1 mm apart along one line: the mesh tolerance is 5e-4 of the diagonal
	const line = []
	for (let i = 0; i <= 10000; i++) {
		line.push(i * 0.001, 0, 0)
	}
	const result = measureCloudChanges(new Float32Array(line), new Float32Array(line), { millimetresPerUnit: 1000 })
	expect(result.tolerance).toBeCloseTo(10 * 5e-4, 6)
})

test('the colours reach full strength at the 95th percentile, so a few far points do not wash out the rest', () => {
	const near = plane(10, 0.1, { z: 2 })
	const far = [100, 0, 0, 0, 100, 0, 100, 100, 0]
	const open = join(plane(40, 0.1), near, far)
	const earlier = join(plane(40, 0.1))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(result.added.change).toHaveLength(103)
	expect(result.range).toBeCloseTo(2, 4)
	expect(result.largestAdded).toBeGreaterThan(90)
})

test('the range is never under four tolerances', () => {
	const open = join(plane(40, 0.1), [0.5, 0.5, 0.35])
	const earlier = join(plane(40, 0.1))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(result.added.change).toHaveLength(1)
	expect(result.range).toBeCloseTo(4 * result.tolerance, 6)
})

test('progress is reported, and ends at its total', () => {
	const onProgress = jest.fn()
	measureCloudChanges(join(plane(30, 0.1)), join(plane(30, 0.1, { z: 1 })), { millimetresPerUnit: 1000, onProgress })
	expect(onProgress).toHaveBeenCalled()
	const [done, total] = onProgress.mock.calls.at(-1)
	expect(done).toBe(total)
	const dones = onProgress.mock.calls.map(([d]) => d)
	expect(dones).toEqual([...dones].sort((a, b) => a - b))
})

test('an empty earlier scan makes every open point added, at no measurable distance', () => {
	const result = measureCloudChanges(join(plane(3, 1)), new Float32Array(0), { millimetresPerUnit: 1000 })
	expect(result.added.positions).toHaveLength(27)
	expect(result.added.change.every((value) => value === Infinity)).toBe(true)
	expect(result.largestAdded).toBe(Infinity)
})
