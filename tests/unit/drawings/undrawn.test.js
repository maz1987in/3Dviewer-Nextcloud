/**
 * What of a drawing isn't drawn: which kinds of things, how many, and the names of the other
 * drawings it refers to, so that no one takes it as complete.
 */
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { drawingOf } from '../../../src/drawings/drawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { block, dxfFile, font, layer, line } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const undrawn = async (parts) => (await readDxf(dxfFile({ ...parts, entities: [line([0, 0], [1, 1]), ...(parts.entities ?? [])] }), font)).undrawn
const thing = (type, on = '0', ...groups) => [0, type, 8, on, ...groups]
const insert = (name, ...groups) => [0, 'INSERT', 8, '0', 2, name, 10, 0, 20, 0, 30, 0, ...groups]
const external = (name, file) => block(name, [], { groups: [1, file] }).map((value, i, all) => (all[i - 1] === 70 ? 4 : value))

test('nothing, for a drawing that is drawn whole', async () => {
	expect(await undrawn({ entities: [[0, 'TEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 1, 1, 'A']] })).toEqual([])
})

test('counts each kind, and what it doesn\'t know as other', async () => {
	const found = await undrawn({ entities: [thing('IMAGE'), thing('IMAGE'), thing('XLINE'), thing('RAY'), thing('3DSOLID', '0', 1, 'nnkf'), thing('TOLERANCE'), thing('OLE2FRAME'), thing('PDFUNDERLAY'), thing('AEC_WALL')] })

	expect(found).toEqual([
		{ kind: 'images', count: 2 },
		{ kind: 'underlays', count: 1 },
		{ kind: 'embedded', count: 1 },
		{ kind: 'solids', count: 1 },
		{ kind: 'construction', count: 2 },
		{ kind: 'tolerances', count: 1 },
		{ kind: 'other', count: 1 },
	])
})

test('leaves out what isn\'t seen in the file\'s own program either', async () => {
	const layers = [layer('0'), layer('OFF', -1), [0, 'LAYER', 2, 'FROZEN', 70, 1, 62, 7, 6, 'CONTINUOUS']]

	expect(await undrawn({ layers, entities: [thing('VIEWPORT'), thing('WIPEOUT'), thing('LIGHT'), thing('IMAGE', 'OFF'), thing('IMAGE', 'FROZEN'), thing('IMAGE', '0', 60, 1)] })).toEqual([])
})

test('tells of what is on a sheet as the sheet, not thing by thing', async () => {
	expect(await undrawn({ entities: [thing('IMAGE'), thing('IMAGE', '0', 67, 1)] })).toEqual([{ kind: 'sheets', count: 1 }, { kind: 'images', count: 1 }])
})

test('counts what is in a block each time it is placed, and not in one that isn\'t', async () => {
	const blocks = [block('LOGO', [thing('IMAGE'), line([0, 0], [1, 0])]), block('FRAME', [insert('LOGO')]), block('UNUSED', [thing('IMAGE')])]

	expect(await undrawn({ blocks, entities: [insert('FRAME'), insert('LOGO', 70, 3, 44, 5)] })).toEqual([{ kind: 'images', count: 4 }])
})

test('names the drawings it refers to, each once', async () => {
	const blocks = [external('site', 'C:\\plans\\Site plan.dwg'), external('grid', '../grid.dwg')]

	expect(await undrawn({ blocks, entities: [insert('site'), insert('site'), insert('grid')] })).toEqual([{ kind: 'external', count: 2, names: ['Site plan.dwg', 'grid.dwg'] }])
})

test('a table and a dimension that the file has no block of', async () => {
	const table = [0, 'ACAD_TABLE', 8, '0', 100, 'AcDbBlockReference', 2, '*T9', 10, 0, 20, 0, 30, 0, 100, 'AcDbTable']
	const radial = [0, 'DIMENSION', 8, '0', 10, 0, 20, 0, 30, 0, 11, 5, 21, 5, 31, 0, 70, 4, 15, 5, 25, 5, 35, 0]
	const linear = [0, 'DIMENSION', 8, '0', 10, 0, 20, 10, 30, 0, 11, 5, 21, 10, 31, 0, 70, 1, 13, 0, 23, 0, 33, 0, 14, 10, 24, 0, 34, 0]

	expect(await undrawn({ entities: [table, radial, linear] })).toEqual([{ kind: 'dimensions', count: 1 }, { kind: 'tables', count: 1 }])
})

test('the drawing says so in its account of itself', async () => {
	const content = await readDxf(dxfFile({ entities: [line([0, 0], [1, 1]), thing('IMAGE')] }), font)

	expect(drawingOf(buildDrawing(content)).undrawn).toEqual([{ kind: 'images', count: 1 }])
})
