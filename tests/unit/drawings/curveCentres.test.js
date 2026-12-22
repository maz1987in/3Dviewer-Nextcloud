/**
 * The centres of a drawing's circles and arcs, told from the straight segments dxf-viewer
 * draws them with: what a click near a hole's middle measures from.
 */
import { centresInRun, circleThrough, curveCentres, drawingCurves } from '../../../src/drawings/curveCentres.js'

/** An arc as dxf-viewer draws it: 5° a segment, 16 for a full circle at least. */
function arc(cx, cy, r, from, to, { step = 5, min = 16 } = {}) {
	const turn = to - from
	const segments = Math.max(Math.ceil(Math.abs(turn) / step), Math.round(min * Math.abs(turn) / 360), 1)
	const points = []
	for (let i = 0; i <= segments; i++) {
		const angle = (from + turn * i / segments) * Math.PI / 180
		points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)])
	}
	return points
}
const circle = (cx, cy, r, options) => arc(cx, cy, r, 0, 360, options)
const near = (found, expected, digits = 6) => {
	expect(found).toHaveLength(expected.length)
	found.forEach((centre, i) => expected[i].forEach((value, axis) => expect(centre[axis]).toBeCloseTo(value, digits)))
}

test('a circle\'s centre, however many segments it is drawn with', () => {
	near(centresInRun(circle(3, -2, 10), 1e-6), [[3, -2, 0]])
	near(centresInRun(circle(0, 0, 0.5), 1e-6), [[0, 0, 0]])
	near(centresInRun(circle(0, 0, 1, { step: 30, min: 16 }), 1e-6), [[0, 0, 0]])
})

test('an arc\'s, turning either way, and the fillets of a rounded rectangle\'s corners', () => {
	near(centresInRun(arc(5, 5, 2, 0, 90), 1e-6), [[5, 5, 0]])
	near(centresInRun(arc(5, 5, 2, 90, 0), 1e-6), [[5, 5, 0]])
	// A slot: two straight sides and a half circle at each end, in one polyline
	const slot = [[0, -1], [10, -1], ...arc(10, 0, 1, -90, 90).slice(1), [0, 1], ...arc(0, 0, 1, 90, 270).slice(1)]
	near(centresInRun(slot, 1e-6), [[10, 0, 0], [0, 0, 0]])
})

test('no centre for what is no curve', () => {
	const square = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]
	const hexagon = arc(0, 0, 1, 0, 360, { step: 60, min: 1 })
	const straight = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]]
	const zigzag = [[0, 0], [1, 0.1], [2, 0], [3, 0.1], [4, 0], [5, 0.1]]
	const ellipse = circle(0, 0, 1).map(([x, y]) => [2 * x, y])
	const short = arc(0, 0, 1, 0, 15)
	for (const run of [square, hexagon, straight, zigzag, ellipse, short]) {
		expect(centresInRun(run, 1e-6)).toEqual([])
	}
})

test('a circle at a slant in space, as a block may place one', () => {
	const tilted = circle(0, 0, 4).map(([x, y]) => [x + 1, y * Math.cos(0.7) + 2, y * Math.sin(0.7) - 3])
	near(centresInRun(tilted, 1e-6), [[1, 2, -3]])
	// Not in one plane, though every end is as far from one point
	const bent = circle(0, 0, 4).map(([x, y], i) => [x, y, i % 2 ? 0.3 : 0])
	expect(centresInRun(bent, 1e-6)).toEqual([])
})

test('far from the origin, in the 32-bit numbers dxf-viewer gives', () => {
	// Survey coordinates: what dxf-viewer stores is relative to a point of its own, in 32 bits
	const origin = [652000, 4521000]
	const run = circle(652013.25, 4521007.5, 0.8).map(([x, y]) => [Math.fround(x - origin[0]) + origin[0], Math.fround(y - origin[1]) + origin[1]])
	near(curveCentres([run], 30 * 1e-6), [[652013.25, 4521007.5, 0]], 3)
})

test('each centre once: concentric circles, and a circle drawn twice', () => {
	near(curveCentres([circle(1, 1, 2), circle(1, 1, 3), circle(1, 1, 2), circle(9, 9, 1)], 1e-6), [[1, 1, 0], [9, 9, 0]])
})

test('three points in line have no circle', () => {
	expect(circleThrough([0, 0, 0], [1, 1, 0], [2, 2, 0])).toBeNull()
	const { centre, radius } = circleThrough([1, 0, 0], [0, 1, 0], [-1, 0, 0])
	near([centre], [[0, 0, 0]])
	expect(radius).toBeCloseTo(1, 9)
})

test('the vertices inside a curve, as one geometry lays them out, and none of its ends', () => {
	// A line, then a quarter arc (18 segments) ending where another line begins
	const run = [[-5, 0], ...arc(0, 5, 5, -90, 0), [5, 10]]
	const { centres, inner } = drawingCurves([[[0, -9], [1, -9]], run], 1e-6)
	near(centres, [[0, 5, 0]])
	// Two vertices a segment: the first run's one, then this run's 20
	expect(inner).toHaveLength(2 * 21)
	const flagged = [...inner.keys()].filter((i) => inner[i])
	// Vertices 2 to 18 of the run (the arc's inside) are segment k's start and segment k - 1's end
	const expected = []
	for (let k = 2; k <= 18; k++) {
		expected.push(2 * (1 + k - 1) + 1, 2 * (1 + k))
	}
	expect(flagged).toEqual(expected.sort((a, b) => a - b))
	expect(drawingCurves([[[0, 0], [1, 0]]], 1e-6)).toEqual({ centres: [], inner: null })
})

test('a circle has no end: its first vertex is inside it too', () => {
	const { inner } = drawingCurves([circle(0, 0, 3)], 1e-6)
	expect(inner.every((flag) => flag === 1)).toBe(true)
})
