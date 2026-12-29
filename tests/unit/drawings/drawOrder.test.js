/**
 * What lies on top of what in a drawing: its own order, layer names aside.
 */
import { Color, Scene } from 'three'
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { createPartHighlight } from '../../../src/utils/partHighlight.js'
import { hidePartsOf, partNumbers } from '../../../src/utils/partsInView.js'
import { createPartsModel } from '../../../src/utils/partsTree.js'
import { legibleColor } from '../../../src/drawings/legibleColor.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { block, dxfFile, font, layer, line, ofType } from '../helpers/dxfFile.js'

beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const RED = 0xff0000
const GREEN = 0x00ff00
const BLUE = 0x0000ff
const [red, green, blue] = [1, 3, 5]
const LAYERS = [layer('0'), layer('A'), layer('Z')]

const corners = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
/** A solid fill of this rectangle. */
const fill = (on, color, [x, y, w, h], handle = null) => [0, 'HATCH', ...(handle ? [5, handle] : []), 8, on, 62, color, 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1,
	2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 3, 72, 0, 73, 1, 93, 4, ...corners(x, y, w, h).flatMap(([cx, cy]) => [10, cx, 20, cy]), 97, 0, 75, 0, 76, 1, 98, 0]
const text = (on, color, x, y, handle = null) => [0, 'TEXT', ...(handle ? [5, handle] : []), 8, on, 62, color, 10, x, 20, y, 30, 0, 40, 5, 1, 'E12']
const stroke = (on, color, from, to, handle = null) => [0, 'LINE', ...(handle ? [5, handle] : []), 8, on, 62, color, ...line(from, to).slice(4)]
const outline = (color, box) => [0, 'LWPOLYLINE', 8, '0', 62, color, 90, 4, 70, 1, ...corners(...box).flatMap(([x, y]) => [10, x, 20, y])]
const insert = (name, x = 0, y = 0) => [0, 'INSERT', 8, '0', 2, name, 10, x, 20, y, 30, 0]
/** A mask as AutoCAD writes one: a square around its middle, y down, cut to these corners. */
const mask = ([x, y, w, h], clip = [[-0.5, -0.5], [0.5, 0.5]]) => [0, 'WIPEOUT', 8, '0', 100, 'AcDbEntity', 100, 'AcDbWipeout', 90, 0, 10, x, 20, y, 30, 0, 11, w, 21, 0, 31, 0, 12, 0, 22, h, 32, 0,
	13, 1, 23, 1, 70, 7, 280, 1, 71, clip.length > 2 ? 2 : 1, 91, clip.length, ...clip.flatMap(([cx, cy]) => [14, cx, 24, cy])]

const read = (entities, parts = {}) => readDxf(dxfFile({ layers: LAYERS, entities, ...parts }), font)
/** What a drawing's objects are painted in before it is on a background, by the colour in the file. */
const painted = (object) => [RED, GREEN, BLUE].find((color) => legibleColor(color, null).getHex() === object.material.color.getHex())
/** The order each colour is painted in, by its last object. */
async function paintedIn(entities, parts) {
	const content = await read(entities, parts)
	const root = buildDrawing(content)
	const order = new Map()
	root.traverse((object) => {
		if (object.geometry && !object.userData.tdvMask) {
			order.set(painted(object), Math.max(order.get(painted(object)) ?? 0, object.renderOrder))
		}
	})
	return { order, content, root }
}
const isOver = ({ order }, top, below) => order.get(top) > order.get(below)

describe('a drawing is painted in its own order', () => {
	test.each([['A', 'Z'], ['Z', 'A'], ['A', 'A']])('text on layer %s over a fill on layer %s is seen', async (textOn, fillOn) => {
		expect(isOver(await paintedIn([fill(fillOn, red, [0, 0, 40, 10]), text(textOn, green, 2, 2)]), GREEN, RED)).toBe(true)
	})

	test.each([['A', 'Z'], ['Z', 'A']])('a fill on layer %s covers what comes before it on layer %s', async (fillOn, other) => {
		const drawn = await paintedIn([text(other, green, 2, 2), stroke(other, blue, [-10, 5], [50, 5]), fill(fillOn, red, [0, 0, 40, 10])])

		expect(isOver(drawn, RED, GREEN)).toBe(true)
		expect(isOver(drawn, RED, BLUE)).toBe(true)
	})

	test('a line after a fill is over it', async () => {
		expect(isOver(await paintedIn([fill('Z', red, [0, 0, 40, 10]), stroke('A', blue, [-10, 5], [50, 5])]), BLUE, RED)).toBe(true)
	})

	test('three fills on one another keep their order', async () => {
		const drawn = await paintedIn([fill('Z', red, [0, 0, 40, 40]), fill('A', green, [5, 5, 30, 30]), fill('0', blue, [10, 10, 20, 20])])

		expect(isOver(drawn, GREEN, RED)).toBe(true)
		expect(isOver(drawn, BLUE, GREEN)).toBe(true)
	})

	test('things apart from each other need no order: they are the objects they were', async () => {
		const row = Array.from({ length: 30 }, (_, i) => [stroke('A', blue, [i * 100, 0], [i * 100 + 20, 0]), fill('A', red, [i * 100 + 50, 0, 20, 20])]).flat()
		const { root } = await paintedIn(row)

		expect(root.children[0].children).toHaveLength(2)
	})

	test('a tall pile of fills stays below the notes and measurements, with its text on top', async () => {
		const pile = Array.from({ length: 300 }, (_, i) => fill('A', i % 2 ? red : green, [0, 0, 40, 10]))
		const drawn = await paintedIn([...pile, text('0', blue, 2, 2)])

		expect(isOver(drawn, BLUE, RED)).toBe(true)
		expect(isOver(drawn, BLUE, GREEN)).toBe(true)
		expect(drawn.order.get(BLUE)).toBeLessThan(900)
	})
})

describe('the order set in the CAD program', () => {
	const table = (pairs, codes = [331, 5]) => [0, 'SECTION', 2, 'OBJECTS', 0, 'SORTENTSTABLE', 5, 'F0', 330, 'F1', 100, 'AcDbSortentsTable', 330, '1F', ...pairs.flatMap(([entity, sort]) => [codes[0], entity, codes[1], sort]), 0, 'ENDSEC']
	const withTable = (entities, objects) => {
		const file = new TextDecoder().decode(dxfFile({ layers: LAYERS, entities })).replace(/0\nEOF\n$/, `${objects.join('\n')}\n0\nEOF\n`)
		return readDxf(new TextEncoder().encode(file).buffer, font)
	}
	const levels = (content) => Object.fromEntries(content.primitives.map(({ color, level = 0 }) => [color, level]))

	test('puts a fill behind text that comes before it in the file', async () => {
		const entities = [text('A', green, 2, 2, 'A1'), fill('Z', red, [0, 0, 40, 10], 'A2')]

		expect(levels(await withTable(entities, table([['A1', 'A2'], ['A2', 'A1']])))).toEqual({ [GREEN]: 0, [RED]: 0 })
		expect(levels(await withTable(entities, table([])))).toEqual({ [GREEN]: 0, [RED]: 1 })
	})

	test('one it does not name keeps its own handle, and handles are numbers', async () => {
		// Sorted as text, "A2" would come after "101"
		const entities = [stroke('A', blue, [-10, 5], [50, 5], '101'), fill('Z', red, [0, 0, 40, 10], '102')]

		expect(levels(await withTable(entities, table([['102', 'A2']])))).toEqual({ [BLUE]: 0, [RED]: 0 })
	})
})

describe('the outline of a fill', () => {
	const BOX = [0, 0, 40, 10]
	const side = (from, to) => stroke('0', blue, from, to)

	test.each([
		['a polyline', [outline(blue, BOX)]],
		['four lines', corners(...BOX).map((from, i, all) => side(from, all[(i + 1) % 4]))],
	])('stays visible when the fill comes after it: %s', async (name, edge) => {
		expect(isOver(await paintedIn([...edge, fill('A', red, BOX)]), BLUE, RED)).toBe(true)
	})

	test('a circle too', async () => {
		const disc = [0, 'HATCH', 8, 'A', 62, red, 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1, 2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 1, 93, 1, 72, 2, 10, 5, 20, 5, 40, 3, 50, 0, 51, 360, 73, 1, 97, 0, 75, 0, 76, 1, 98, 0]
		const circle = [0, 'CIRCLE', 8, '0', 62, blue, 10, 5, 20, 5, 30, 0, 40, 3]

		expect(isOver(await paintedIn([circle, disc]), BLUE, RED)).toBe(true)
		expect(isOver(await paintedIn([[...circle.slice(0, -1), 2], disc]), BLUE, RED)).toBe(false)
	})
})

test('the outline of a mask stays visible too', async () => {
	const { root, order } = await paintedIn([outline(blue, [10, 0, 20, 10]), mask([10, 0, 20, 10])])
	let found = null
	root.traverse((object) => { found = object.userData.tdvMask ? object : found })

	expect(order.get(BLUE)).toBeGreaterThan(found.renderOrder)
})

describe('blocks', () => {
	const sign = (name = 'SIGN') => block(name, [fill('0', red, [0, 0, 40, 10]), text('0', green, 2, 2)])
	const hidden = block('HIDDEN', [text('0', green, 2, 2), fill('0', red, [0, 0, 40, 10])])

	test('keep their own order, wherever they are placed', async () => {
		expect(isOver(await paintedIn([insert('SIGN')], { blocks: [sign()] }), GREEN, RED)).toBe(true)
		expect(isOver(await paintedIn([insert('HIDDEN')], { blocks: [hidden] }), RED, GREEN)).toBe(true)
	})

	test('and when they are placed so often that they are drawn as copies', async () => {
		const many = (name) => Array.from({ length: 400 }, (_, i) => insert(name, i * 100, 0))
		expect(isOver(await paintedIn(many('SIGN'), { blocks: [sign()] }), GREEN, RED)).toBe(true)
		expect(isOver(await paintedIn(many('HIDDEN'), { blocks: [hidden] }), RED, GREEN)).toBe(true)
	})

	test('and inside another', async () => {
		const outer = block('OUTER', [fill('0', blue, [-5, -5, 60, 30]), insert('SIGN')])
		const drawn = await paintedIn([insert('OUTER')], { blocks: [sign(), outer] })

		expect(isOver(drawn, RED, BLUE)).toBe(true)
		expect(isOver(drawn, GREEN, RED)).toBe(true)
	})

	test('one placed on a fill is over it, and under a fill that comes later', async () => {
		const plain = block('PLAIN', [text('0', green, 2, 2)])
		const drawn = await paintedIn([fill('Z', red, [0, 0, 60, 30]), insert('PLAIN', 5, 5), fill('A', blue, [0, 0, 60, 30])], { blocks: [plain] })

		expect(isOver(drawn, GREEN, RED)).toBe(true)
		expect(isOver(drawn, BLUE, GREEN)).toBe(true)
	})

	test('the arrowheads of dimensions make no levels', async () => {
		const arrow = [0, 'SOLID', 8, '0', 62, red, 10, 0, 20, 0, 30, 0, 11, 5, 21, 1, 31, 0, 12, 5, 22, -1, 32, 0]
		const dimension = [0, 'DIMENSION', 8, '0', 2, '*D1', 10, 0, 20, 0, 30, 0, 11, 0, 21, 0, 31, 0, 70, 32]
		const { content } = await paintedIn(Array.from({ length: 20 }, () => dimension), { blocks: [block('*D1', [stroke('0', green, [0, 0], [40, 0]), arrow])] })

		expect(content.primitives.some(({ level }) => level > 0)).toBe(false)
	})
})

describe('a mask', () => {
	const BOX = [10, 0, 20, 10]
	const maskOf = (root) => {
		let found = null
		root.traverse((object) => { found = object.userData.tdvMask ? object : found })
		return found
	}

	test('covers what comes before it, and not what comes after', async () => {
		const { root, content, order } = await paintedIn([stroke('A', blue, [0, 5], [50, 5]), mask(BOX), text('Z', green, 12, 2)])

		expect(maskOf(root).renderOrder).toBeGreaterThan(order.get(BLUE))
		expect(order.get(GREEN)).toBeGreaterThan(maskOf(root).renderOrder)
		expect(content.undrawn).toEqual([])
	})

	test('lies where the file has it, a rectangle or cut to a shape', async () => {
		const points = async (clip) => {
			const { primitives } = await read([mask(BOX, clip)])
			return [...new Set(ofType(primitives, 'TRIANGLE').flatMap(({ vertices }) => vertices.map(([x, y]) => `${x},${y}`)))].sort()
		}

		expect(await points()).toEqual(['10,0', '10,10', '30,0', '30,10'])
		// y runs down in a mask's own coordinates
		expect(await points([[-0.5, 0.5], [0.5, 0.5], [0, -0.5], [-0.5, 0.5]])).toEqual(['10,0', '20,10', '30,0'])
	})

	test('is the colour of the background, and clears where there is none', async () => {
		const object = maskOf((await paintedIn([stroke('A', blue, [0, 5], [50, 5]), mask(BOX)])).root)
		const drawnOn = (background) => object.onBeforeRender({}, { background }, null, object.geometry, object.material)

		drawnOn(new Color(0x123456))
		expect(object.material.color.getHex()).toBe(0x123456)
		expect(object.material.opacity).toBe(1)
		drawnOn(null)
		expect(object.material.opacity).toBe(0)
		// Written over what is there, not mixed with it
		expect(object.material.blending).toBe(0)
	})

	test('leaves notes and links saved with the drawing where they were', async () => {
		const lines = [stroke('A', blue, [0, 0], [50, 0]), stroke('A', blue, [0, 0], [0, 20])]

		expect((await read([...lines, mask([40, 10, 60, 60])])).origin.slice(0, 2)).toEqual([25, 10])
	})

	test('can\'t be picked: nothing is seen there', async () => {
		const object = maskOf((await paintedIn([stroke('A', blue, [0, 5], [50, 5]), mask(BOX)])).root)
		const hits = []
		object.raycast({}, hits)

		expect(hits).toEqual([])
	})
})

describe('the levels are the drawing\'s own business', () => {
	// Red, green, red and green again on one layer, with a mask at the end
	const stack = [
		fill('A', red, [0, 0, 60, 60]), fill('A', green, [5, 5, 50, 50]), fill('A', red, [10, 10, 40, 40]), fill('A', green, [15, 15, 30, 30]),
		stroke('Z', blue, [0, 0], [60, 60]), mask([20, 20, 10, 10]),
	]

	test('Parts has the rows it had, and so have the numbers links know parts by', async () => {
		const { root } = await paintedIn(stack)
		const model = createPartsModel(root)
		const [layerA, layerZ] = model.topLevel()

		expect(model.topLevel().map(({ label }) => label)).toEqual(['A', 'Z'])
		expect(model.childrenOf(layerA)).toHaveLength(2)
		expect(layerZ.parts).toBe(1)
		expect(partNumbers(root)).toHaveLength(3)
	})

	test('what a colour has on every level is hidden, and found, with its row', async () => {
		const { root } = await paintedIn(stack)
		const model = createPartsModel(root)
		const [row] = model.childrenOf(model.topLevel()[0])
		const above = row.head.children[0]

		expect(above.renderOrder).toBeGreaterThan(row.head.renderOrder)
		expect(model.pathTo(above).at(-1)).toBe(row)
	})

	test('a link that hides a part leaves the levels and masks of the others', async () => {
		const { root } = await paintedIn(stack)
		const shown = []
		// The second of three is hidden: the red, as parts are numbered by layer and colour
		const undo = hidePartsOf(root, { count: 3, runs: [1, 1, 1] })
		root.traverseVisible((object) => { if (object.geometry) { shown.push(object.userData.tdvMask ? 'mask' : painted(object)) } })

		expect(shown.sort()).toEqual([BLUE, GREEN, GREEN, 'mask'].sort())
		undo()
		expect(root.children[0].children.every(({ visible }) => visible)).toBe(true)
	})

	test('the tint on a chosen part is on each of its levels, over that level', async () => {
		const { root } = await paintedIn(stack)
		const model = createPartsModel(root)
		const scene = new Scene().add(root)
		const row = model.childrenOf(model.topLevel()[0])[0]

		expect(createPartHighlight(scene).show(model.renderablesOf(row))).toBe(2)
		const tints = scene.children.find(({ name }) => name === 'parts-highlight').children.map(({ renderOrder }) => renderOrder)
		expect(tints).toEqual([row.head, ...row.head.children].map(({ renderOrder }) => renderOrder))
	})

	test('a mask in a model in space is left out: depth decides there', () => {
		const vertices = [[0, 0, 0], [1, 0, 0], [0, 0, 5]]
		const root = buildDrawing({ flat: false, unit: 1, layers: new Map(), primitives: [{ type: 'TRIANGLE', layer: '0', color: RED, vertices }, { type: 'TRIANGLE', layer: '0', color: 0x1000000, vertices }] })

		expect(root.children[0].children).toHaveLength(1)
	})
})
