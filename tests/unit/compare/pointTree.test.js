/**
 * The k-d tree Changes uses to find the nearest point of one scan to each point of another.
 */
import { buildPointTree } from '../../../src/compare/pointTree.js'

// A small seeded generator, so a failure can be run again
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

function cloud(count, seed, scale = 10) {
	const next = random(seed)
	const positions = new Float32Array(count * 3)
	for (let i = 0; i < positions.length; i++) {
		positions[i] = (next() - 0.5) * scale
	}
	return positions
}

function bruteNearestSq(positions, x, y, z, skipZero = false) {
	let best = Infinity
	for (let i = 0; i < positions.length; i += 3) {
		const d = (positions[i] - x) ** 2 + (positions[i + 1] - y) ** 2 + (positions[i + 2] - z) ** 2
		if (skipZero && d === 0) {
			continue
		}
		best = Math.min(best, d)
	}
	return best
}

test('the nearest point is the one a search of every point finds', () => {
	const points = cloud(5000, 1)
	const queries = cloud(500, 2, 14)
	const tree = buildPointTree(points)
	expect(tree.count).toBe(5000)
	for (let i = 0; i < queries.length; i += 3) {
		const [x, y, z] = [queries[i], queries[i + 1], queries[i + 2]]
		expect(tree.nearestSq(x, y, z)).toBeCloseTo(bruteNearestSq(points, x, y, z), 5)
	}
})

test('a point far from the cloud still finds its nearest', () => {
	const points = cloud(2000, 3)
	const tree = buildPointTree(points)
	expect(tree.nearestSq(500, -300, 40)).toBeCloseTo(bruteNearestSq(points, 500, -300, 40), 1)
})

test('the nearest other point passes over the point itself and its duplicates', () => {
	const points = new Float32Array([0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 4, 0])
	const tree = buildPointTree(points)
	expect(tree.nearestSq(0, 0, 0)).toBe(0)
	expect(tree.nearestOtherSq(0, 0, 0)).toBe(9)
	const many = cloud(3000, 4)
	const other = buildPointTree(many)
	for (let i = 0; i < 300; i += 3) {
		expect(other.nearestOtherSq(many[i], many[i + 1], many[i + 2])).toBeCloseTo(bruteNearestSq(many, many[i], many[i + 1], many[i + 2], true), 5)
	}
})

test('many points at one place are put in a tree, and found', () => {
	const points = new Float32Array(3 * 10000).fill(2)
	points.set([5, 5, 5], 0)
	const tree = buildPointTree(points)
	expect(tree.nearestSq(2, 2, 2)).toBe(0)
	expect(tree.nearestOtherSq(2, 2, 2)).toBeCloseTo(27, 5)
})

test('an empty cloud has no nearest point', () => {
	const tree = buildPointTree(new Float32Array(0))
	expect(tree.count).toBe(0)
	expect(tree.nearestSq(1, 2, 3)).toBe(Infinity)
	expect(tree.nearestOtherSq(1, 2, 3)).toBe(Infinity)
})

test('the tree does not change the positions it is given', () => {
	const points = cloud(100, 5)
	const before = points.slice()
	buildPointTree(points)
	expect(points).toEqual(before)
})

test('in place, the tree puts the points in its own order in the array it is given, and finds them there', () => {
	const points = cloud(3000, 6)
	const before = Array.from({ length: 3000 }, (_, i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]].join())
	const queries = cloud(100, 7)
	const expected = []
	for (let i = 0; i < queries.length; i += 3) {
		expected.push(bruteNearestSq(points, queries[i], queries[i + 1], queries[i + 2]))
	}
	const tree = buildPointTree(points, { inPlace: true })
	const after = Array.from({ length: 3000 }, (_, i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]].join())
	expect(after).not.toEqual(before)
	expect([...after].sort()).toEqual([...before].sort())
	for (let i = 0; i < queries.length; i += 3) {
		expect(tree.nearestSq(queries[i], queries[i + 1], queries[i + 2])).toBeCloseTo(expected[i / 3], 5)
	}
})

test('a pile of points at one place is passed over as one point, not searched point by point', () => {
	const pile = new Float32Array(3 * 400000).fill(1)
	pile.set([5, 5, 5], 0)
	const tree = buildPointTree(pile)
	const started = Date.now()
	for (let i = 0; i < 1000; i++) {
		expect(tree.nearestOtherSq(1, 1, 1)).toBeCloseTo(48, 4)
		expect(tree.nearestSq(1.5, 1, 1)).toBeCloseTo(0.25, 6)
	}
	expect(Date.now() - started).toBeLessThan(300)
})

test('what goes with each point, such as its normal, is put in the tree\'s order with it', () => {
	const count = 5000
	const positions = new Float32Array(count * 3)
	const tags = new Float32Array(count * 3)
	for (let i = 0; i < count; i++) {
		positions.set([Math.sin(i) * 100, Math.cos(i * 1.7) * 50, (i % 97) - 40], i * 3)
		tags.set([i, -i, i * 2], i * 3)
	}
	const original = positions.slice()
	const tree = buildPointTree(positions, { inPlace: true, alongside: [tags] })
	for (const i of [0, 17, 2500, 4999]) {
		tree.nearestSq(original[i * 3], original[i * 3 + 1], original[i * 3 + 2])
		const j = tree.lastFound()
		expect(Array.from(tags.slice(j * 3, j * 3 + 3))).toEqual([i, -i, i * 2])
	}
})
