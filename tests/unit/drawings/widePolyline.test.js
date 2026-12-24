/**
 * Polylines with a width, which is a measure of the drawing and not of the pen: arrowheads,
 * donuts, thick borders.
 */
import { readDxf } from '../../../src/drawings/readDxf.js'
import { areaOf, dxfFile, extent, font, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

/** An LWPOLYLINE; each vertex is x, y and the groups after them. */
const light = (vertices, { closed = false, width = null, type = null } = {}) => [0, 'LWPOLYLINE', 8, '0', ...(type ? [6, type] : []), 90, vertices.length, 70, closed ? 1 : 0,
	...(width === null ? [] : [43, width]), ...vertices.flatMap(([x, y, ...groups]) => [10, x, 20, y, ...groups])]
/** The old POLYLINE, with a VERTEX for each. */
const heavy = (vertices, { closed = false, widths = [] } = {}) => [0, 'POLYLINE', 8, '0', 66, 1, 10, 0, 20, 0, 30, 0, 70, closed ? 1 : 0, ...widths,
	...vertices.flatMap(([x, y, ...groups]) => [0, 'VERTEX', 8, '0', 10, x, 20, y, 30, 0, ...groups]), 0, 'SEQEND', 8, '0']
const DASHED = [0, 'LTYPE', 2, 'DASHED', 70, 0, 3, '', 72, 65, 73, 2, 40, 15, 49, 10, 74, 0, 49, -5, 74, 0]

async function drawn(entity, tables = {}) {
	const { primitives } = await readDxf(dxfFile({ tables, entities: [entity] }), font)
	return { fill: ofType(primitives, 'TRIANGLE'), lines: ofType(primitives, 'POLYLINE') }
}

test('an arrow has its head: as wide as it starts, down to its point', async () => {
	const { fill, lines } = await drawn(light([[0, 0], [10, 0, 40, 4, 41, 0], [16, 0]]))

	expect(extent(fill)).toEqual([[10, 16], [-2, 2]])
	expect(areaOf(fill)).toBeCloseTo(12)
	// What a click snaps to
	expect(extent(lines)).toEqual([[0, 16], [0, 0]])
})

test('a donut is a disc, or a ring, and keeps the circle its centre is found by', async () => {
	const donut = (width) => light([[0, 0, 42, 1], [5, 0, 42, 1]], { closed: true, width })
	const disc = await drawn(donut(5))
	const ring = await drawn(donut(1))

	const [x, y] = extent(disc.fill)
	expect([x[0], x[1], y[0], y[1]].map((v) => Math.round(v * 100) / 100)).toEqual([-2.5, 7.5, -5, 5])
	expect(areaOf(disc.fill) / (Math.PI * 25)).toBeCloseTo(1, 2)
	expect(areaOf(ring.fill) / (Math.PI * (9 - 4))).toBeCloseTo(1, 2)
	expect(extent(disc.lines)[0].map(Math.round)).toEqual([0, 5])
})

test('a thick rectangle has square corners', async () => {
	const { fill } = await drawn(light([[0, 0], [100, 0], [100, 50], [0, 50]], { closed: true, width: 2 }))

	expect(extent(fill)).toEqual([[-1, 101], [-1, 51]])
	expect(areaOf(fill)).toBeCloseTo(102 * 52 - 98 * 48)
})

test('a sharp turn is cut off, not drawn to a far point', async () => {
	const { fill } = await drawn(light([[0, 0], [100, 0], [0, 2]], { width: 4 }))

	expect(extent(fill)[0][1]).toBeLessThan(103)
})

test('a POLYLINE has its own widths, and its vertices theirs', async () => {
	const all = await drawn(heavy([[0, 0], [10, 0]], { widths: [40, 5, 41, 5] }))
	const second = await drawn(heavy([[0, 0], [10, 0, 40, 4, 41, 0], [16, 0]]))

	expect(extent(all.fill)).toEqual([[0, 10], [-2.5, 2.5]])
	expect(extent(second.fill)).toEqual([[10, 16], [-2, 2]])
})

test('one without a width is a line as before', async () => {
	expect((await drawn(light([[0, 0], [10, 0], [10, 5]], { width: 0 }))).fill).toEqual([])
	expect((await drawn(heavy([[0, 0], [10, 0]], { widths: [40, 0, 41, 0] }))).fill).toEqual([])
})

test('a dashed one is filled in its dashes', async () => {
	const { fill } = await drawn(light([[0, 0], [40, 0]], { width: 2, type: 'DASHED' }), { LTYPE: [DASHED] })

	// 0-10, 15-25 and 30-40
	expect(areaOf(fill)).toBeCloseTo(60)
	expect(fill.flatMap(({ vertices }) => vertices.map(([x]) => x)).every((x) => x <= 10 || (x >= 15 && x <= 25) || x >= 30)).toBe(true)
})
