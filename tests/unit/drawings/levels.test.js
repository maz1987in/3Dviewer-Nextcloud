/**
 * The levels of what lies on what, on a grid that gets coarser when a drawing is a lot of work.
 */
import { Levels, MAX_LEVEL } from '../../../src/drawings/levels.js'

const [RED, GREEN, BLUE] = [1, 2, 3]
const at = (x, y) => ({ x, y })
const FRAME = [{ vertices: [at(0, 0), at(1000, 1000)] }]
const box = (x, y, w, h) => [at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)]
const fill = (levels, color, [a, b, c, d]) => {
	levels.begin()
	levels.addTriangle([a, b, c])
	levels.addTriangle([a, c, d])
	return levels.place(true, color)
}
const line = (levels, color, from, to) => {
	levels.begin()
	levels.addLine(from, to)
	return levels.place(false, color)
}

test('a fill goes above another colour below it, not above its own or one beside it', () => {
	const levels = new Levels(FRAME, 64)

	expect(fill(levels, RED, box(0, 0, 200, 200))).toBe(0)
	expect(fill(levels, RED, box(100, 100, 200, 200))).toBe(0)
	expect(fill(levels, GREEN, box(600, 600, 200, 200))).toBe(0)
	expect(fill(levels, GREEN, box(50, 50, 100, 100))).toBe(1)
	expect(line(levels, BLUE, at(0, 100), at(1000, 100))).toBe(1)
	expect(line(levels, BLUE, at(400, 0), at(400, 1000))).toBe(0)
	expect(levels.top).toBe(1)
})

test('what is far outside the grid is still found', () => {
	const levels = new Levels(FRAME, 64)
	fill(levels, RED, box(1e6, 1e6, 1e5, 1e5))

	expect(fill(levels, GREEN, box(1e6, 1e6, 1e5, 1e5))).toBe(1)
	expect(line(levels, BLUE, at(1e6, 1e6), at(1.1e6, 1.1e6))).toBe(1)
})

test('there is an end to the levels', () => {
	const levels = new Levels(FRAME, 16)
	const given = Array.from({ length: 200 }, (_, i) => fill(levels, i % 2 ? RED : GREEN, box(0, 0, 1000, 1000)))

	expect(Math.max(...given)).toBe(MAX_LEVEL)
})

test('a coarser grid knows all that the fine one did', () => {
	const levels = new Levels(FRAME, 256)
	fill(levels, RED, box(10, 10, 5, 5))
	fill(levels, GREEN, box(10, 10, 5, 5))
	line(levels, BLUE, at(900, 900), at(905, 905))
	levels.coarsen()

	expect(levels.size).toBe(64)
	expect(line(levels, BLUE, at(12, 12), at(13, 13))).toBe(1)
	expect(fill(levels, RED, box(900, 900, 5, 5))).toBe(1)
	expect(fill(levels, RED, box(500, 500, 5, 5))).toBe(0)
})

test('thousands of fills as large as the drawing make it coarser', () => {
	const levels = new Levels(FRAME, 256)
	for (let i = 0; i < 1000; i++) {
		fill(levels, RED, box(0, 0, 1000, 1000))
	}

	expect(levels.size).toBe(64)
	expect(fill(levels, GREEN, box(0, 0, 1000, 1000))).toBe(1)
})

test('one thing with thousands of long triangles is given up on, and counts as its box', () => {
	const levels = new Levels(FRAME, 256)
	levels.begin()
	let drawn = 0
	while (!levels.overspent && drawn < 50000) {
		levels.addTriangle([at(drawn % 1000, 0), at(drawn % 1000 + 1, 0), at(drawn % 1000, 1000)])
		drawn++
	}

	expect(drawn).toBeLessThan(50000)
	levels.begin()
	expect(levels.overspent).toBe(false)
	expect(levels.size).toBe(64)
})

test('the grid is laid over all of a drawing, however long its first things are', () => {
	const long = Array.from({ length: 300 }, () => ({ vertices: Array.from({ length: 1000 }, (_, i) => at(i / 1000, 0)) }))
	const levels = new Levels([...long, ...Array.from({ length: 300 }, (_, i) => ({ vertices: [at(i, i), at(i + 1, i + 1)] }))], 64)

	expect(levels.within((250 - levels.x) * levels.perX)).toBeLessThan(63)
})

test('a grid taken over from a block that is done knows nothing of it', () => {
	const block = new Levels(FRAME, 64)
	for (const color of [RED, GREEN, BLUE, RED]) {
		fill(block, color, box(0, 0, 1000, 1000))
	}
	const next = new Levels(FRAME, 64, undefined, block)

	expect(next.top).toBe(0)
	expect(line(next, BLUE, at(0, 0), at(1000, 1000))).toBe(0)
	expect(fill(next, GREEN, box(0, 0, 1000, 1000))).toBe(1)
	expect(fill(next, GREEN, box(0, 0, 1000, 1000))).toBe(1)
})
