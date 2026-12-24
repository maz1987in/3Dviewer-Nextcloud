/**
 * A drawing's sheets, laid out for printing, aren't drawn beside its model. How many of them
 * have something on them is told, and nothing of the empty ones that nearly every file has.
 */
import { drawingOf, sheetsNotShown } from '../../../src/drawings/drawing.js'
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { block, dxfFile, font, layer, line } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const MODEL = line([0, 0], [10, 0])
const on = (sheet, ...entities) => block(`*Paper_Space${sheet}`, entities)
const active = (entity) => [...entity, 67, 1]
const viewport = (id) => [0, 'VIEWPORT', 8, '0', 10, 5, 20, 4, 30, 0, 40, 12, 41, 9, 68, id, 69, id]
const insert = (name) => [0, 'INSERT', 8, '0', 2, name, 10, 0, 20, 0, 30, 0]
const text = [0, 'TEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 1, 1, 'REV C']

const read = async ({ blocks = [], entities = [MODEL], ...rest }) => readDxf(dxfFile({ ...rest, blocks: [block('*Model_Space', []), ...blocks], entities }), font)
const sheets = async (parts) => (await read(parts)).undrawn.find(({ kind }) => kind === 'sheets')?.count ?? 0

test('counts the sheet that was open when the file was saved, and those in blocks of their own', async () => {
	const { undrawn, primitives } = await read({ blocks: [on('', viewport(1)), on('0', text, viewport(1))], entities: [MODEL, active(text), active(line([0, 0], [1, 1]))] })

	expect(undrawn).toEqual([{ kind: 'sheets', count: 2 }])
	expect(primitives).toHaveLength(1)
})

test('says nothing of the sheets that nobody used, with the viewports CAD programs give them', async () => {
	expect(await sheets({ blocks: [on(''), on('0', viewport(1), viewport(2))], entities: [MODEL, active(viewport(1)), active(viewport(2))] })).toBe(0)
	expect(await sheets({})).toBe(0)
})

test('nor of one where nothing would be seen', async () => {
	const layers = [layer('0'), layer('OFF', -1), [0, 'LAYER', 2, 'FROZEN', 70, 1, 62, 7, 6, 'CONTINUOUS']]
	const pattern = [0, 'ATTDEF', 8, '0', 10, 0, 20, 0, 30, 0, 40, 1, 1, '', 3, 'Revision', 2, 'REV', 70, 0]
	const blocks = [
		block('EMPTY', []), block('NESTED', [insert('EMPTY'), pattern]), block('ITSELF', [insert('ITSELF')]),
		on('0', line([0, 0], [1, 1], 'OFF'), line([0, 0], [1, 1], 'FROZEN'), [...line([0, 0], [1, 1]), 60, 1]),
		on('1', insert('NESTED'), insert('ITSELF'), insert('MISSING'), pattern),
	]

	expect(await sheets({ layers, blocks })).toBe(0)
})

test('nor of one whose viewport is cut to an outline drawn on it, which is no more than the viewport', async () => {
	const outline = [0, 'LWPOLYLINE', 5, 'A1', 100, 'AcDbEntity', 8, '0', 100, 'AcDbPolyline', 90, 3, 70, 1, 10, 0, 20, 0, 10, 9, 20, 0, 10, 9, 20, 9]
	const cut = [0, 'VIEWPORT', 5, 'A2', 100, 'AcDbEntity', 8, '0', 100, 'AcDbViewport', 10, 5, 20, 4, 40, 12, 41, 9, 68, 2, 69, 2, 340, 'a1']

	expect(await sheets({ blocks: [on('0', outline, cut)], entities: [MODEL, active(outline), active(cut)] })).toBe(0)
	expect(await sheets({ blocks: [on('0', outline, cut, text)] })).toBe(1)
	expect(await sheets({ blocks: [on('0', outline, viewport(2))] })).toBe(1)
})

test('counts a sheet for what the viewer can\'t draw too, and for another drawing\'s title block', async () => {
	const frame = block('frame', [], { groups: [1, 'frame.dwg'] }).map((value, i, all) => (all[i - 1] === 70 ? 4 : value))
	const blocks = [frame, block('TITLE', [text]), block('SET', [insert('TITLE')]), on('0', [0, 'IMAGE', 8, '0']), on('1', insert('frame')), on('2', insert('SET'))]

	expect(await sheets({ blocks })).toBe(3)
})

test('takes the names of the blocks in capitals, or as AutoCAD R12 writes them', async () => {
	expect(await sheets({ blocks: [block('*PAPER_SPACE0', [text]), block('$PAPER_SPACE', [text]), block('*Paper_Space_notes', [text])] })).toBe(2)
})

test('leaves out the sheet that is drawn because the model is empty', async () => {
	const { undrawn, primitives } = await read({ blocks: [on('0', text)], entities: [active(MODEL)] })

	expect(primitives).toHaveLength(1)
	expect(undrawn).toEqual([{ kind: 'sheets', count: 1 }])
	expect((await read({ entities: [active(MODEL)] })).undrawn).toEqual([])
})

test('counts them for a model in space, without its views on them', async () => {
	const face = [0, '3DFACE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 1, 21, 0, 31, 0, 12, 1, 22, 1, 32, 5, 13, 0, 23, 1, 33, 5]
	const { flat, undrawn } = await read({ blocks: [on('0', text)], entities: [face, active(text)] })

	expect(flat).toBe(false)
	expect(undrawn).toEqual([{ kind: 'sheets', count: 2 }])
})

test('the viewer reads the count from the drawing', async () => {
	const drawing = buildDrawing(await read({ blocks: [on('0', text)] }))

	expect(sheetsNotShown(drawing)).toBe(1)
	expect(drawingOf(drawing).flat).toBe(true)
	expect(sheetsNotShown(buildDrawing(await read({})))).toBe(0)
	expect(sheetsNotShown(null)).toBe(0)
})
