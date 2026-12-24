/**
 * What AutoCAD has beyond lines and text, in terms dxf-viewer draws: leaders, tables,
 * arc-length dimensions, multilines, traces.
 */
import { readDxf } from '../../../src/drawings/readDxf.js'
import { areaOf, block, dxfFile, extent, font, layer, line, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const read = (parts) => readDxf(dxfFile(parts), font)
const rounded = ([x, y]) => [Math.round(x * 100) / 100 + 0, Math.round(y * 100) / 100 + 0]
// dxf-viewer takes a line of two segments apart
const linesOf = (content) => ofType(content.primitives, 'POLYLINE').map(({ vertices }) => vertices.map(rounded))

describe('a leader', () => {
	const leader = (points, { style = 'ISO', groups = [], after = [] } = {}) => [0, 'LEADER', 5, 'F1', 100, 'AcDbEntity', 8, 'NOTES', 100, 'AcDbLeader', 3, style, 71, 1, 72, 0, 73, 3, 74, 1, 75, 0, 40, 0, 41, 0,
		...groups, 76, points.length, ...points.flatMap(([x, y]) => [10, x, 20, y, 30, 0]), 211, 1, 221, 0, 231, 0, ...after]
	const STYLE = [0, 'DIMSTYLE', 2, 'ISO', 40, 2, 41, 3]
	const POINTS = [[0, 0], [30, 0], [40, 10]]

	test('is its line, with an arrowhead of its dimension style\'s size at its first point', async () => {
		const content = await read({ layers: [layer('0'), layer('NOTES', 1)], tables: { DIMSTYLE: [STYLE] }, entities: [leader(POINTS)] })
		const head = ofType(content.primitives, 'TRIANGLE')

		expect(linesOf(content)).toEqual([POINTS.slice(0, 2), POINTS.slice(1)])
		expect(content.primitives[0]).toMatchObject({ layer: 'NOTES', color: 0xff0000 })
		// 3 x 2 long, a third of that wide
		expect(extent(head).flat().map((v) => Math.round(v * 100) / 100 + 0)).toEqual([0, 6, -1, 1])
	})

	test('takes the size and colour it overrides, and has no head without one or without the room', async () => {
		const override = [1001, 'ACAD', 1000, 'DSTYLE', 1002, '{', 1070, 41, 1040, 5, 1070, 176, 1070, 3, 1002, '}']
		const own = await read({ tables: { DIMSTYLE: [STYLE] }, entities: [leader(POINTS, { after: override })] })
		const short = await read({ tables: { DIMSTYLE: [STYLE] }, entities: [leader([[0, 0], [4, 0], [40, 10]])] })
		const none = await read({ tables: { DIMSTYLE: [STYLE] }, entities: [leader(POINTS).map((value, i, all) => (all[i - 1] === 71 ? 0 : value))] })

		expect(extent(ofType(own.primitives, 'TRIANGLE'))[0][1]).toBeCloseTo(10)
		expect(own.primitives[0].color).toBe(0x00ff00)
		expect(ofType(short.primitives, 'TRIANGLE')).toEqual([])
		expect(ofType(none.primitives, 'TRIANGLE')).toEqual([])
	})

	test('ends in the block its style names, turned the way the arrow points', async () => {
		const dot = block('_TICK', [line([-1, 0], [0, 0]), line([0, -0.5], [0, 0.5])], { record: 'B7' })
		const content = await read({ tables: { DIMSTYLE: [[...STYLE, 341, 'B7']] }, blocks: [dot], entities: [leader([[0, 0], [0, 30]])] })

		expect(ofType(content.primitives, 'TRIANGLE')).toEqual([])
		// The arrow points down: the tick lies across it, 6 wide, and its stem goes up
		expect(linesOf(content)).toEqual(expect.arrayContaining([[[0, 6], [0, 0]], [[-3, 0], [3, 0]]]))
	})
})

describe('a multileader', () => {
	const context = ({ content }) => [300, 'CONTEXT_DATA{', 40, 1, 10, 50, 20, 40, 30, 0, 41, 4, 140, 6, 145, 2, 174, 1, 175, 6, 176, 0, 177, 0, ...content,
		110, 50, 120, 40, 130, 0, 111, 1, 121, 0, 131, 0, 112, 0, 122, 1, 132, 0, 297, 0,
		302, 'LEADER{', 290, 1, 291, 1, 10, 45, 20, 40, 30, 0, 11, 1, 21, 0, 31, 0, 90, 0, 40, 5,
		304, 'LEADER_LINE{', 10, 0, 20, 0, 30, 0, 91, 0, 305, '}', 303, '}', 301, '}']
	const multileader = (parts, after) => [0, 'MULTILEADER', 5, 'F2', 330, '1F', 100, 'AcDbEntity', 8, 'NOTES', 62, 5, 100, 'AcDbMLeader', ...context(parts),
		340, '2AF', 90, 0, 170, 1, 91, 0xC1000000 | 0, 341, '14', 171, -2, 290, 1, 291, 1, 41, 5, 42, 6, ...after]
	const TEXT = [290, 1, 304, 'SEE \\PNOTE', 11, 0, 21, 0, 31, 1, 340, '11', 12, 52, 22, 42, 32, 0, 13, 1, 23, 0, 33, 0, 42, 0, 43, 0, 44, 0, 45, 1, 170, 1, 90, 0xC3000003 | 0, 171, 1, 172, 5,
		91, 0xC0000000 | 0, 141, 0, 92, 0, 291, 0, 292, 0, 173, 0, 293, 0, 142, 0, 143, 0, 294, 0, 295, 0, 296, 0]

	test('is its line up to the landing, its arrowhead and its text', async () => {
		const content = await read({ entities: [multileader({ content: TEXT }, [172, 2])] })
		const colour = (rgb) => ofType(content.primitives, 'TRIANGLE').filter(({ color }) => color === rgb)

		expect(linesOf(content)).toEqual([[[0, 0], [45, 40]], [[45, 40], [50, 40]]])
		expect(content.primitives.every((primitive) => primitive.layer === 'NOTES')).toBe(true)
		// The head in the entity's blue, 6 long and 2 wide; the text in the green it names
		expect(areaOf(colour(0x0000ff))).toBeCloseTo(6)
		const [x, y] = extent(colour(0x00ff00))
		expect(x[0]).toBeGreaterThan(52)
		expect(y[1]).toBeLessThan(42.5)
		expect(y[0]).toBeLessThan(35)
		expect(content.flat).toBe(true)
	})

	test('with a block has the block, and the attribute\'s value in it', async () => {
		const bubble = block('BUBBLE', [line([-1, 0], [1, 0]), [0, 'ATTDEF', 5, 'D1', 8, '0', 10, 0, 20, 0, 30, 0, 40, 1, 1, '', 2, 'NO', 3, '', 70, 0]], { record: 'B9' })
		const placed = [290, 0, 296, 1, 341, 'B9', 14, 0, 24, 0, 34, 1, 15, 60, 25, 40, 35, 0, 16, 10, 26, 10, 36, 10, 46, 0, 93, 0xC1000000 | 0, ...Array.from({ length: 16 }, () => [47, 0]).flat()]
		const content = await read({ blocks: [bubble], entities: [multileader({ content: placed }, [172, 1, 330, 'D1', 177, 1, 44, 0, 302, 'A7'])] })

		expect(linesOf(content)).toContainEqual([[50, 40], [70, 40]])
		const text = ofType(content.primitives, 'TRIANGLE').filter(({ vertices }) => vertices.every(([vx]) => vx > 55))
		expect(extent(text)[1][1]).toBeCloseTo(50, 0)
	})
})

test('a table is the block the file has of it, turned as the table is', async () => {
	const grid = block('*T1', [line([0, 0], [20, 0]), [0, 'MTEXT', 8, '0', 10, 1, 20, -1, 30, 0, 40, 2, 71, 1, 1, 'DOOR']])
	// Its cells have groups of the same codes, which are not its block's or its place's
	const cells = [91, 1, 92, 1, 141, 5, 142, 20, 171, 1, 1, 'DOOR', 2, '*T9', 10, 999, 20, 999, 30, 0]
	const table = [0, 'ACAD_TABLE', 5, 'F3', 100, 'AcDbEntity', 8, 'SCHEDULE', 100, 'AcDbBlockReference', 2, '*T1', 10, 100, 20, 50, 30, 0, 100, 'AcDbTable', 342, '29B', 343, '4F3', 11, 0, 21, 1, 31, 0, 90, 22, ...cells]

	const content = await read({ blocks: [grid], entities: [table] })

	expect(linesOf(content)).toEqual([[[100, 50], [100, 70]]])
	expect(ofType(content.primitives, 'TRIANGLE').length).toBeGreaterThan(20)
	expect(content.primitives.every((primitive) => primitive.layer === 'SCHEDULE')).toBe(true)
})

test.each([['ARC_DIMENSION', [100, 'AcDbArcDimension', 13, 0, 23, 0, 33, 0, 14, 10, 24, 0, 34, 0, 70, 0, 40, 0, 41, 1]], ['LARGE_RADIAL_DIMENSION', [100, 'AcDbRadialDimensionLarge', 13, 0, 23, 0, 33, 0, 40, 0.7]]])('%s is the block the file has of it', async (type, own) => {
	const dimension = [0, type, 5, 'F4', 100, 'AcDbEntity', 8, 'DIM', 100, 'AcDbDimension', 2, '*D1', 10, 5, 20, 5, 30, 0, 11, 5, 21, 6, 31, 0, 70, 37, 3, 'ISO-25', ...own]

	const content = await read({ blocks: [block('*D1', [line([1, 2], [3, 4])])], entities: [dimension] })

	expect(linesOf(content)).toEqual([[[1, 2], [3, 4]]])
})

test('a trace is a filled band', async () => {
	const { primitives } = await read({ entities: [[0, 'TRACE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 0, 21, 2, 31, 0, 12, 10, 22, 0, 32, 0, 13, 10, 23, 2, 33, 0]] })

	expect(areaOf(primitives)).toBeCloseTo(20)
})

describe('a multiline', () => {
	const vertex = ([x, y], [dx, dy], [mx, my], elements) => [11, x, 21, y, 31, 0, 12, dx, 22, dy, 32, 0, 13, mx, 23, my, 33, 0, ...elements.flatMap((params) => [74, params.length, ...params.flatMap((p) => [41, p]), 75, 0])]
	const multiline = (flags, vertices) => [0, 'MLINE', 5, 'F5', 100, 'AcDbEntity', 8, 'WALLS', 100, 'AcDbMline', 340, '18', 40, 1, 70, 0, 71, flags, 72, vertices.length, 73, 2, 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1, ...vertices.flat()]

	test('is a line for each of its elements', async () => {
		const content = await read({ entities: [multiline(1, [vertex([0, 0], [1, 0], [0, 1], [[1, 0], [-1, 0]]), vertex([10, 0], [1, 0], [0, 1], [[1, 0], [-1, 0]])])] })

		expect(linesOf(content)).toEqual([[[0, 1], [10, 1]], [[0, -1], [10, -1]]])
		expect(content.primitives[0].layer).toBe('WALLS')
	})

	test('closed comes back to its start, and cut has its gap', async () => {
		const square = [[[0, 0], [1, 0], [1, 1]], [[10, 0], [0, 1], [-1, 1]], [[10, 10], [-1, 0], [-1, -1]], [[0, 10], [0, -1], [1, -1]]]
		const closed = await read({ entities: [multiline(3, square.map(([at, way, mitre]) => vertex(at, way, mitre, [[1, 0]])))] })
		const cut = await read({ entities: [multiline(1, [vertex([0, 0], [1, 0], [0, 1], [[0, 0, 4, 6]]), vertex([10, 0], [1, 0], [0, 1], [[0, 0]])])] })

		expect(linesOf(closed)).toEqual([[[1, 1], [9, 1], [9, 9], [1, 9], [1, 1]]])
		expect(linesOf(cut)).toEqual([[[0, 0], [4, 0]], [[6, 0], [10, 0]]])
	})
})
