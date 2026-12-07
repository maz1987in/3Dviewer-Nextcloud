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

test('the tolerance is never under 0.01 mm, however dense the points', () => {
	// Points a thousandth of a millimetre apart
	const line = []
	for (let i = 0; i <= 1000; i++) {
		line.push(i * 1e-6, 0, 0)
	}
	const result = measureCloudChanges(new Float32Array(line), new Float32Array(line), { millimetresPerUnit: 1000 })
	expect(result.tolerance).toBeCloseTo(1e-5, 9)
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

test('a stray point far away does not raise the tolerance past a real change', () => {
	// Points a centimetre apart, a stray return a kilometre off, and 10 cm of new material
	const block = plane(5, 0.01, { z: 0.1 })
	const open = join(plane(40, 0.01), [1000, 0, 0], block)
	const earlier = join(plane(40, 0.01))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(result.tolerance).toBeCloseTo(0.03, 4)
	expect(result.added.change.filter((value) => value < 1)).toHaveLength(25)
})

test('where both scans are sparser, as far from the scanner, the points have to be further apart to be coloured', () => {
	// Dense near the scanner, ten times sparser further off, and the earlier scan sampled
	// half a spacing over everywhere: nothing changed
	const sparse = (offset) => plane(10, 1, { offset: 10 + offset })
	const open = join(plane(40, 0.1), sparse(0))
	const earlier = join(plane(40, 0.1, { offset: 0.05 }), sparse(0.5))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(result.added.change).toHaveLength(0)
	expect(result.removed.change).toHaveLength(0)
	expect(result.largestAdded).toBe(0)
	expect(result.largestRemoved).toBe(0)
})

test('a change in the sparser part is still coloured when it is larger than its own spacing allows', () => {
	const sparse = plane(10, 1, { offset: 10 })
	const open = join(plane(40, 0.1), sparse, [14, 14, 6])
	const earlier = join(plane(40, 0.1), sparse)
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 })
	expect(Array.from(result.added.change)).toEqual([6])
})

test('a size given is the tolerance, in the positions\' units, however the scans are spaced', () => {
	const open = join(plane(20, 0.1), [5, 5, 0.3])
	const earlier = join(plane(20, 0.1))
	// Positions in metres: 0.5 mm is 0.0005 of them
	const fine = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000, toleranceMm: 0.5 })
	expect(fine.tolerance).toBeCloseTo(0.0005, 9)
	const coarse = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000, toleranceMm: 10000 })
	expect(coarse.tolerance).toBeCloseTo(10, 9)
	expect(coarse.added.positions).toHaveLength(0)
	// None given, or none that is a size: the automatic one
	const automatic = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000 }).tolerance
	expect(measureCloudChanges(open, earlier, { millimetresPerUnit: 1000, toleranceMm: 0 }).tolerance).toBe(automatic)
	expect(measureCloudChanges(open, earlier, { millimetresPerUnit: 1000, toleranceMm: null }).tolerance).toBe(automatic)
})

test('a size given colours what moved further, however sparse the scans are there', () => {
	// Points a metre apart, and one a metre and a half off them: below the scans' own spacing
	const open = join(plane(10, 1), [4.5, 4.5, 1.5])
	const earlier = join(plane(10, 1))
	const result = measureCloudChanges(open, earlier, { millimetresPerUnit: 1000, toleranceMm: 1000 })
	expect(triples(result.added.positions)).toEqual([[4.5, 4.5, 1.5]])
	expect(result.removed.positions).toHaveLength(0)
})
