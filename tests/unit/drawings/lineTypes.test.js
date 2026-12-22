/**
 * The line type each line of a drawing is drawn in, resolved as CAD programs resolve it, and
 * its pattern in the drawing's units.
 */
import { readDxf } from '../../../src/drawings/readDxf.js'

const section = (name, ...groups) => [0, 'SECTION', 2, name, ...groups.flat(), 0, 'ENDSEC']
const table = (name, records) => [0, 'TABLE', 2, name, 70, records.length, ...records.flat(), 0, 'ENDTAB']
const ltype = (name, pattern) => [0, 'LTYPE', 2, name, 70, 0, 3, name, 72, 65, 73, pattern.length,
	40, pattern.reduce((sum, length) => sum + Math.abs(length), 0), ...pattern.flatMap((length) => [49, length, 74, 0])]
const layer = (name, lineType = 'CONTINUOUS') => [0, 'LAYER', 2, name, 70, 0, 62, 7, 6, lineType]

/** A LINE, with the line type and scale it names, if any. */
function line(from, to, { layer: on = '0', type = null, scale = null } = {}) {
	return [0, 'LINE', ...(on === null ? [] : [8, on]), ...(type ? [6, type] : []), ...(scale ? [48, scale] : []),
		10, from[0], 20, from[1], 30, 0, 11, to[0], 21, to[1], 31, 0]
}
/** An open LWPOLYLINE of this many points, to make a block heavy enough to be instanced. */
function zigzag(points, { layer: on = null, type = null } = {}) {
	// From x = 100, clear of the lines the tests look at
	const vertices = Array.from({ length: points }, (_, i) => [10, 100 + i, 20, i % 2])
	return [0, 'LWPOLYLINE', ...(on === null ? [] : [8, on]), ...(type ? [6, type] : []), 90, points, 70, 0, ...vertices.flat()]
}
const insert = (name, at, { layer: on = '0', type = null, scale = 1 } = {}) => [0, 'INSERT', 8, on, ...(type ? [6, type] : []), 2, name, 10, at[0], 20, at[1], 30, 0, 41, scale, 42, scale]
/** A linear DIMENSION, whose lines dxf-viewer draws itself. */
const dimension = (on) => [0, 'DIMENSION', 8, on, 10, 0, 20, 10, 30, 0, 11, 5, 21, 10, 31, 0, 70, 1, 13, 0, 23, 0, 33, 0, 14, 10, 24, 0, 34, 0]
const block = (name, entities) => [0, 'BLOCK', 8, '0', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, ...entities.flat(), 0, 'ENDBLK', 8, '0']

/** A DXF file of these parts. */
function file({ header = [], ltypes = [], layers = [], blocks = [], entities = [] }) {
	const groups = [
		...section('HEADER', header),
		...section('TABLES', table('LTYPE', [ltype('CONTINUOUS', []), ...ltypes]), table('LAYER', [layer('0'), ...layers])),
		...section('BLOCKS', ...blocks),
		...section('ENTITIES', ...entities),
		0, 'EOF',
	]
	return new TextEncoder().encode(groups.join('\n') + '\n').buffer
}

const DASHED = ltype('DASHED', [0.5, -0.25])
const CENTER = ltype('CENTER', [1.25, -0.25, 0.25, -0.25])

/** The pattern each line is drawn in, by the x where it starts. */
async function patterns(parts) {
	const { primitives, lineTypes } = await readDxf(file(parts), async () => null)
	const lines = primitives.filter(({ type }) => type === 'POLYLINE')
	return new Map(lines.map(({ vertices, lineType }) => [Math.round(Math.min(...vertices.map(([x]) => x))), lineType === null ? null : lineTypes.get(lineType)]))
}

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

describe('a line', () => {
	test('is drawn in the line type it names', async () => {
		const found = await patterns({ ltypes: [DASHED, CENTER], entities: [line([0, 0], [10, 0], { type: 'DASHED' }), line([20, 0], [30, 0], { type: 'CENTER' })] })

		expect(found.get(0)).toEqual([0.5, -0.25])
		expect(found.get(20)).toEqual([1.25, -0.25, 0.25, -0.25])
	})

	test('is scaled by its own line type scale and the drawing\'s $LTSCALE', async () => {
		const found = await patterns({
			header: [9, '$LTSCALE', 40, 2],
			ltypes: [DASHED],
			entities: [line([0, 0], [10, 0], { type: 'DASHED', scale: 3 }), line([20, 0], [30, 0], { type: 'DASHED' })],
		})

		expect(found.get(0)).toEqual([3, -1.5])
		expect(found.get(20)).toEqual([1, -0.5])
	})

	test('BYLAYER, or naming none, is drawn in its layer\'s line type', async () => {
		const found = await patterns({
			ltypes: [DASHED],
			layers: [layer('HIDDEN', 'DASHED')],
			entities: [line([0, 0], [10, 0], { layer: 'HIDDEN', type: 'BYLAYER' }), line([20, 0], [30, 0], { layer: 'HIDDEN' }), line([40, 0], [50, 0])],
		})

		expect(found.get(0)).toEqual([0.5, -0.25])
		expect(found.get(20)).toEqual([0.5, -0.25])
		expect(found.get(40)).toBeNull()
	})

	test('is solid when its line type is CONTINUOUS, not in the file, has no pattern or only gaps, or is BYBLOCK outside a block', async () => {
		const found = await patterns({
			ltypes: [ltype('EMPTY', []), ltype('GAPS', [-1])],
			entities: [
				line([0, 0], [10, 0], { type: 'CONTINUOUS' }),
				line([20, 0], [30, 0], { type: 'NOWHERE' }),
				line([40, 0], [50, 0], { type: 'EMPTY' }),
				line([60, 0], [70, 0], { type: 'BYBLOCK' }),
				line([80, 0], [90, 0], { type: 'GAPS' }),
			],
		})

		expect([...found.values()]).toEqual([null, null, null, null, null])
	})

	test.each([['before', true], ['after', false]])('keeps its line type with a dimension of its layer and colour %s it, which stays solid', async (_, first) => {
		const dashed = line([0, -50], [100, -50], { layer: 'DIM', type: 'DASHED' })
		const { primitives, lineTypes } = await readDxf(file({
			ltypes: [DASHED],
			layers: [layer('DIM')],
			entities: first ? [dashed, dimension('DIM')] : [dimension('DIM'), dashed],
		}), async () => null)
		const lines = primitives.filter(({ type }) => type === 'POLYLINE')
		const isDashed = ({ vertices }) => vertices.every(([, y]) => Math.abs(y + 50) < 1e-6)

		expect(lines.filter(isDashed).map(({ lineType }) => lineTypes.get(lineType))).toEqual([[0.5, -0.25]])
		expect(lines.filter((primitive) => !isDashed(primitive)).length).toBeGreaterThan(0)
		expect(lines.filter((primitive) => !isDashed(primitive)).map(({ lineType }) => lineType)).toEqual(lines.filter((primitive) => !isDashed(primitive)).map(() => null))
	})

	test('keeps its line type in a drawing\'s own case, whatever case the entity writes it in', async () => {
		const found = await patterns({ ltypes: [DASHED], entities: [line([0, 0], [10, 0], { type: 'dashed' })] })

		expect(found.get(0)).toEqual([0.5, -0.25])
	})
})

describe.each([
	// Placed once, a block is merged into the drawing; placed often with many vertices, it is drawn as instances
	['placed once', 1],
	['placed many times', 4],
])('in a block %s', (_, count) => {
	const places = Array.from({ length: count }, (_, i) => [i * 1000, 0])
	const heavy = zigzag(400, { layer: '0' })

	test('BYBLOCK is drawn in the line type of the INSERT', async () => {
		const found = await patterns({
			ltypes: [DASHED],
			blocks: [block('B', [line([0, 0], [10, 0], { type: 'BYBLOCK' }), heavy])],
			entities: places.map((at) => insert('B', at, { type: 'DASHED' })),
		})

		for (const [x] of places) {
			expect(found.get(x)).toEqual([0.5, -0.25])
		}
	})

	test('a line with no layer of its own is drawn in the line type of the INSERT\'s layer', async () => {
		const found = await patterns({
			ltypes: [DASHED],
			layers: [layer('HIDDEN', 'DASHED')],
			blocks: [block('B', [line([0, 0], [10, 0], { layer: null }), heavy])],
			entities: places.map((at) => insert('B', at, { layer: 'HIDDEN' })),
		})

		for (const [x] of places) {
			expect(found.get(x)).toEqual([0.5, -0.25])
		}
	})

	test('a line on layer 0 is drawn in the line type of the INSERT\'s layer, as CAD draws it', async () => {
		const found = await patterns({
			ltypes: [DASHED],
			layers: [layer('HIDDEN', 'DASHED')],
			blocks: [block('B', [line([0, 0], [10, 0], { layer: '0', type: 'BYLAYER' }), heavy])],
			entities: places.map((at) => insert('B', at, { layer: 'HIDDEN' })),
		})

		for (const [x] of places) {
			expect(found.get(x)).toEqual([0.5, -0.25])
		}
	})

	test('its pattern is scaled with the block, each INSERT by its own scale', async () => {
		const found = await patterns({
			ltypes: [DASHED],
			blocks: [block('B', [line([0, 0], [10, 0], { type: 'DASHED' }), heavy])],
			entities: places.map((at, i) => insert('B', at, { scale: i + 2 })),
		})

		places.forEach(([x], i) => {
			expect(found.get(x)).toEqual([0.5 * (i + 2), -0.25 * (i + 2)])
		})
	})

	test('a line type the block\'s line names is kept, whatever the INSERT\'s', async () => {
		const found = await patterns({
			ltypes: [DASHED, CENTER],
			blocks: [block('B', [line([0, 0], [10, 0], { type: 'CENTER' }), heavy])],
			entities: places.map((at) => insert('B', at, { type: 'DASHED' })),
		})

		for (const [x] of places) {
			expect(found.get(x)).toEqual([1.25, -0.25, 0.25, -0.25])
		}
	})
})
