/**
 * What lies on top of what in a drawing: its own order, layer names aside.
 */
import { Box3, Color, Scene, Vector3 } from 'three'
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

	test('with coordinates that differ in their last digits, as programs write them', async () => {
		const survey = ([x, y, w, h]) => [x + 431207.25, y + 5412087.5, w, h]
		const nearly = ([x, y, w, h]) => [x + 1e-7, y - 1e-7, w, h]

		expect(isOver(await paintedIn([outline(blue, nearly(survey(BOX))), fill('A', red, survey(BOX))]), BLUE, RED)).toBe(true)
	})

	test('with fewer decimals than the fill has', async () => {
		for (const at of [131.123456789, 517.987654321, 1033.456789012]) {
			const [x, y, w, h] = [at, at + 7.000000444, 40, 10]
			const short = ([cx, cy]) => [Number(cx.toPrecision(9)), Number(cy.toPrecision(9))]
			const edge = [0, 'LWPOLYLINE', 8, '0', 62, blue, 90, 4, 70, 1, ...corners(x, y, w, h).map(short).flatMap(([cx, cy]) => [10, cx, 20, cy])]

			expect(isOver(await paintedIn([edge, fill('A', red, [x, y, w, h])]), BLUE, RED)).toBe(true)
		}
	})

	test('but not a line that leaves it, or one between two fills', async () => {
		const open = [0, 'LWPOLYLINE', 8, '0', 62, blue, 90, 3, 70, 0, 10, 0, 20, 0, 10, 40, 20, 0, 10, 70, 20, 5]
		expect(isOver(await paintedIn([open, fill('A', red, BOX)]), BLUE, RED)).toBe(false)

		const between = stroke('0', blue, [40, 10], [60, 0])
		expect(isOver(await paintedIn([between, fill('A', red, BOX), fill('A', red, [60, 0, 40, 10]), fill('A', red, [30, 0, 40, 10])]), BLUE, RED)).toBe(false)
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

describe('a see-through fill', () => {
	const see = (hatch, group440) => [...hatch.slice(0, 4), 440, group440, ...hatch.slice(4)]
	const HALF = 0x02000080
	const zone = (color, box) => see(fill('0', color, box), HALF)
	const objectIn = (root, color) => {
		let found = null
		root.traverse((object) => { found = object.geometry && !object.userData.tdvMask && painted(object) === color ? object : found })
		return found
	}

	test('lets what is under it be seen, and keeps its place in the order', async () => {
		const drawn = await paintedIn([stroke('A', blue, [-10, 5], [50, 5]), zone(red, [0, 0, 40, 10])])

		expect(isOver(drawn, RED, BLUE)).toBe(true)
		expect(objectIn(drawn.root, RED).material.opacity).toBeCloseTo(0.5, 1)
		expect(objectIn(drawn.root, BLUE).material.opacity).toBe(1)
	})

	test('takes how much from its layer when it has none of its own', async () => {
		const zones = [...layer('ZONES'), 100, 'AcDbLayerTableRecord', 1001, 'AcCmTransparency', 1071, 0x02000080]
		const { root } = await paintedIn([fill('ZONES', red, [0, 0, 40, 10]), fill('A', green, [50, 0, 40, 10])], { layers: [...LAYERS, zones] })

		expect(objectIn(root, RED).material.opacity).toBeCloseTo(0.5, 1)
		expect(objectIn(root, GREEN).material.opacity).toBe(1)
	})

	test('in a block too, and one that is solid says so itself', async () => {
		const blocks = [block('ZONE', [zone(red, [0, 0, 40, 10])])]
		const placed = await paintedIn([insert('ZONE')], { blocks })
		const many = await paintedIn(Array.from({ length: 400 }, (_, i) => insert('ZONE', i * 100)), { blocks })
		const solid = await paintedIn([see(fill('0', red, [0, 0, 40, 10]), 0x020000FF)])

		expect(objectIn(placed.root, RED).material.opacity).toBeCloseTo(0.5, 1)
		expect(objectIn(many.root, RED).material.opacity).toBeCloseTo(0.5, 1)
		expect(objectIn(solid.root, RED).material.opacity).toBe(1)
	})

	test('in a block takes it from the layer the block is on, or from the block, as its colour', async () => {
		const zones = [...layer('ZONES'), 1001, 'AcCmTransparency', 1071, HALF]
		const placed = (inside, more) => Promise.all([1, 400].map((times) => paintedIn(Array.from({ length: times }, (_, i) => [...insert('ZONE', i * 100), ...more]), { layers: [...LAYERS, zones], blocks: [block('ZONE', [inside])] })))
		const opacities = (drawings) => drawings.map(({ root }) => objectIn(root, RED).material.opacity.toFixed(1))
		const onZones = [8, 'ZONES']

		expect(opacities(await placed(fill('0', red, [0, 0, 40, 10]), onZones))).toEqual(['0.5', '0.5'])
		expect(opacities(await placed(fill('0', red, [0, 0, 40, 10]), []))).toEqual(['1.0', '1.0'])
		expect(opacities(await placed(see(fill('0', red, [0, 0, 40, 10]), 0x01000000), [440, HALF]))).toEqual(['0.5', '0.5'])
		expect(opacities(await placed(see(fill('0', red, [0, 0, 40, 10]), 0x01000000), []))).toEqual(['1.0', '1.0'])
		expect(opacities(await placed(fill('A', red, [0, 0, 40, 10]), [440, HALF]))).toEqual(['1.0', '1.0'])
	})

	test('takes it from its layer after a lot of extended data too', async () => {
		const zones = [...layer('ZONES'), 1001, 'OTHER', ...Array.from({ length: 60 }, () => [1000, 'x'.repeat(200)]).flat(), 1001, 'AcCmTransparency', 1071, HALF]
		const { root } = await paintedIn([fill('ZONES', red, [0, 0, 40, 10])], { layers: [...LAYERS, zones] })

		expect(objectIn(root, RED).material.opacity).toBeCloseTo(0.5, 1)
	})

	test('that is a wide polyline doesn\'t take that of a vertex', async () => {
		const wide = [0, 'POLYLINE', 8, '0', 62, red, 66, 1, 70, 0, 40, 4, 41, 4, ...[[0, 0], [50, 0]].flatMap(([x, y]) => [0, 'VERTEX', 8, '0', 440, HALF, 10, x, 20, y]), 0, 'SEQEND']
		const { root } = await paintedIn([wide])

		expect(objectIn(root, RED).material.opacity).toBe(1)
	})

	test('has the row and the number a solid one has', async () => {
		const { root } = await paintedIn([zone(red, [0, 0, 40, 10]), fill('0', red, [50, 0, 40, 10])])

		expect(partNumbers(root)).toHaveLength(1)
	})
})

describe('links made before masks were drawn know the parts by number', () => {
	const names = (root) => partNumbers(root).map((object) => `${object.parent.name}:${object.type}:${painted(object)}`)
	const both = async (entities, inBlock) => {
		const parts = (extra) => ({ layers: [...LAYERS, layer('M')], blocks: [block('B', [...extra, ...inBlock])] })
		const without = await paintedIn(entities, parts([]))
		const withMask = await paintedIn(entities, parts([[...mask([0, 0, 5, 5]).slice(0, 2), 8, 'A', ...mask([0, 0, 5, 5]).slice(4)]]))
		return [names(without.root), names(withMask.root)]
	}

	test('the layers stay in their order', async () => {
		const inserts = Array.from({ length: 300 }, (_, i) => insert('B', i * 100))
		const [without, withMask] = await both([...inserts, stroke('A', red, [0, 50], [10, 50])], [stroke('M', green, [0, 0], [10, 0]), stroke('M', green, [0, 5], [10, 5])])

		expect(withMask).toEqual(without)
	})

	test('and a block is drawn as copies, or not, as it was', async () => {
		const inserts = Array.from({ length: 260 }, (_, i) => insert('B', i * 100))
		const [without, withMask] = await both([...inserts, fill('M', red, [0, 50, 10, 10])], [stroke('M', green, [0, 0], [10, 0])])

		expect(withMask).toEqual(without)
	})
})

describe('when a drawing is more than the levels and the grid are made for', () => {
	const far = 5e6
	/** Fills on fills, red last or green last by turns, each pair in a place of its own; returns those painted wrong. */
	const wrongIn = (content, places) => places.filter(([x, y, last]) => {
		const at = content.primitives.filter(({ type, vertices }) => type === 'TRIANGLE' && vertices.some(([vx]) => vx >= x - 1 && vx <= x + 21) && vertices.some(([, vy]) => vy >= y - 1 && vy <= y + 21))
		const level = (color) => Math.max(...at.filter((one) => one.color === color).map((one) => one.level ?? 0))
		return level(last) <= level(last === RED ? GREEN : RED)
	})
	const pairs = (count, left = 0, bottom = 0) => {
		const places = Array.from({ length: count }, (_, i) => [left + (i % 10) * 30, bottom + Math.floor(i / 10) * 30, i % 2 ? RED : GREEN])
		return { places, fills: places.flatMap(([x, y, last]) => [fill('0', last === RED ? green : red, [x, y, 20, 20]), fill('0', last === RED ? red : green, [x, y, 20, 20])]) }
	}

	test('touching blocks with levels of their own don\'t rise over what is on top of them', async () => {
		const seat = block('SEAT', [fill('0', red, [0, 0, 10, 10]), fill('0', green, [2, 2, 6, 6]), text('0', red, 3, 3)])
		const row = Array.from({ length: 60 }, (_, i) => insert('SEAT', i * 10, 0))
		const drawn = await paintedIn([...row, stroke('A', blue, [0, 5], [600, 5])], { blocks: [seat] })

		expect(isOver(drawn, BLUE, RED)).toBe(true)
		expect(isOver(drawn, BLUE, GREEN)).toBe(true)
	})

	test('a sheet\'s frame far from the model doesn\'t stretch the grid', async () => {
		const { places, fills } = pairs(100, far, far)
		const frame = Array.from({ length: 40 }, (_, i) => [...stroke('0', blue, [0, i], [400, i]), 67, 1])

		expect(wrongIn(await read([...fills, ...frame]), places)).toEqual([])
	})

	test('a block counts as large as it is, not as the point it is placed at', async () => {
		const { places, fills } = pairs(100)

		expect(wrongIn(await read([insert('OUTER')], { blocks: [block('INNER', fills), block('OUTER', [insert('INNER')])] }), places)).toEqual([])
	})
})

describe('what an order table is about', () => {
	const objects = (...pairs) => ['0', 'SECTION', '2', 'OBJECTS', '0', 'SORTENTSTABLE', '5', 'F0', ...pairs.flatMap(([entity, sort]) => ['331', entity, '5', sort]), '0', 'ENDSEC']
	const withTable = (entities, blocks, ...pairs) => {
		const file = new TextDecoder().decode(dxfFile({ layers: LAYERS, blocks, entities })).replace(/0\nEOF\n$/, `${objects(...pairs).join('\n')}\n0\nEOF\n`)
		return readDxf(new TextEncoder().encode(file).buffer, font)
	}

	test('one for a sheet leaves the model as it is', async () => {
		const BOX = [0, 0, 40, 10]
		const sheet = [...stroke('0', green, [0, 0], [1, 0], 'B1'), 67, 1]
		const { primitives } = await withTable([[0, 'LWPOLYLINE', 5, 'A1', ...outline(blue, BOX).slice(2)], fill('A', red, BOX, 'A2'), sheet], [], ['B1', 'B1'])

		expect(primitives.find(({ color }) => color === BLUE).level ?? 0).toBe(primitives.find(({ color }) => color === RED).level ?? 0)
	})

	test('an attribute stays with its block, whoever the file says owns it', async () => {
		const tag = block('TAG', [stroke('0', blue, [0, 0], [1, 0])])
		const placed = [0, 'INSERT', 5, 'A3', 8, '0', 66, 1, 2, 'TAG', 10, 2, 20, 2, 30, 0]
		const attribute = [0, 'ATTRIB', 5, 'A4', 330, '1F', 8, '0', 62, green, 10, 2, 20, 2, 30, 0, 40, 5, 1, 'E12', 2, 'NO', 70, 0]
		const { primitives } = await withTable([fill('0', red, [0, 0, 40, 10], 'A1'), placed, attribute, [0, 'SEQEND', 5, 'A5']], [tag], ['A3', 'A3'], ['A1', 'A1'])
		const level = (color) => primitives.find((one) => one.color === color).level ?? 0

		expect(level(GREEN)).toBe(level(RED))
	})
})

test('a face covers nothing: CAD draws its edges', async () => {
	const face = [0, '3DFACE', 8, '0', 62, red, 10, 0, 20, 0, 30, 0, 11, 40, 21, 0, 31, 0, 12, 40, 22, 10, 32, 0, 13, 0, 23, 10, 33, 0]
	const { order } = await paintedIn([stroke('A', blue, [0, 5], [40, 5]), face])

	expect(order.get(BLUE)).toBeGreaterThan(order.get(RED))
})

test('points shown as shapes after a text are no text', async () => {
	const { content } = await paintedIn([text('0', green, 0, 0), [0, 'POINT', 8, '0', 62, red, 10, 50, 20, 50, 30, 0]], { header: [9, '$PDMODE', 70, 34, 9, '$PDSIZE', 40, 5] })

	expect(content.primitives.filter(({ color }) => color === RED).some(({ isText }) => isText)).toBe(false)
})

test('a mask too far away to draw is left out, and none makes the drawing larger', async () => {
	const lines = [stroke('A', blue, [0, 0], [50, 0]), stroke('A', blue, [0, 0], [0, 20])]
	const size = async (entities) => new Box3().setFromObject((await paintedIn(entities)).root).getSize(new Vector3()).toArray()

	expect(await size([...lines, mask([1e40, 0, 10, 10])])).toEqual([50, 20, 0])
	expect(await size([...lines, mask([1000, 0, 10, 10])])).toEqual([50, 20, 0])
})

describe('a mask far from the drawing', () => {
	const [X, Y] = [500000.123, 4000000.457]
	const ends = (content) => ofType(content.primitives, 'POLYLINE').flatMap(({ vertices }) => vertices)
	const near = (found) => {
		expect(found.length).toBeGreaterThan(0)
		found.forEach(([x, y]) => {
			expect(Math.abs(x - X - Math.round((x - X) / 100.25) * 100.25)).toBeLessThan(1e-4)
			expect(Math.abs(y - Y)).toBeLessThan(1e-4)
		})
	}

	test.each([0, 1e9, 1e12])('doesn\'t cost the lines their digits, at %s and first in the file', async (at) => {
		near(ends(await read([mask([at, 0, 10, 10]), stroke('A', blue, [X, Y], [X + 100.25, Y])])))
	})

	test('nor in a block whose base point is as far from zero as what is in it', async () => {
		const plan = block('PLAN', [mask([X, Y, 10, 10]), stroke('A', blue, [X, Y], [X + 100.25, Y])])
		plan[plan.indexOf(10) + 1] = X
		plan[plan.indexOf(20) + 1] = Y

		near(ends(await read([insert('PLAN', X, Y)], { blocks: [plan] })))
	})

	test('nor where there are leftovers near zero', async () => {
		const site = Array.from({ length: 300 }, () => stroke('A', blue, [X, Y], [X + 100.25, Y]))
		const leftovers = Array.from({ length: 10 }, () => stroke('Z', red, [0, 0], [5, 5]))
		const far = async (entities, blocks) => near(ends(await read([...entities, ...site, ...leftovers], { blocks })).filter(([x]) => x > 100))

		await far([mask([0, 0, 10, 10])], [])
		await far([insert('DOT', X, Y)], [block('DOT', [stroke('A', blue, [0, 0], [100.25, 0])]), block('UNUSED', [mask([0, 0, 1, 1])])])
	})

	test('nor where the first block draws nothing but a mask', async () => {
		const blocks = [block('EMPTY', []), block('NOTHING', [insert('EMPTY', 3, 4), mask([0, 0, 5, 5])])]

		near(ends(await read([insert('NOTHING', 90, 50), stroke('A', blue, [X, Y], [X + 100.25, Y])], { blocks })))
	})

	test('nor does one far mask move the others of a block with nothing else', async () => {
		const { primitives } = await read([insert('MASKS')], { blocks: [block('MASKS', [mask([1e12, 0, 5, 5]), mask([10, 0, 5, 5]), mask([20, 0, 5, 5])])] })
		const xs = primitives.flatMap(({ vertices }) => vertices.map(([x]) => x)).filter((x) => x < 1e6)

		expect([...new Set(xs)].sort((a, b) => a - b)).toEqual([10, 15, 20, 25])
	})

	test.each([1, 400])('nor in a block, placed %s times', async (times) => {
		const inserts = Array.from({ length: times }, (_, i) => insert('B', X + (i % 4) * 100.25, Y))
		near(ends(await read(inserts, { blocks: [block('B', [mask([1e9, 0, 10, 10]), stroke('A', blue, [0, 0], [100.25, 0])])] })))
	})
})

test('a large block after many others still has its order', async () => {
	const pile = Array.from({ length: 60 }, (_, i) => fill('0', i % 2 ? red : green, [0, 0, 100, 100]))
	const places = Array.from({ length: 2500 }, (_, i) => [(i % 50) * 30, Math.floor(i / 50) * 30])
	const large = places.flatMap(([x, y]) => [fill('0', green, [x, y, 20, 20]), fill('0', red, [x, y, 20, 20])])
	const names = Array.from({ length: 80 }, (_, i) => `P${i}`)
	const { primitives } = await read([insert('LARGE')], { blocks: [...names.map((name) => block(name, pile)), block('LARGE', large)] })
	const level = (color) => new Map(ofType(primitives, 'TRIANGLE').filter((one) => one.color === color).map((one) => [`${Math.floor(Math.min(...one.vertices.map(([x]) => x)) / 30 + 0.01)},${Math.floor(Math.min(...one.vertices.map(([, y]) => y)) / 30 + 0.01)}`, one.level ?? 0]))
	const [top, below] = [level(RED), level(GREEN)]

	expect(top.size).toBe(2500)
	expect([...top].filter(([place, high]) => high <= below.get(place))).toEqual([])
})

test('a block with a mask and things that draw nothing opens', async () => {
	const nothing = [0, 'LWPOLYLINE', 8, '0', 90, 1, 70, 0, 10, 5, 20, 5]
	const blocks = [block('NOTHING', [nothing, mask([NaN, 0, 5, 5])]), block('MASKS', Array.from({ length: 3 }, () => mask([0, 0, 5, 5])))]

	expect(ofType((await read([insert('NOTHING'), insert('MASKS'), stroke('A', blue, [0, 0], [10, 0])], { blocks })).primitives, 'POLYLINE')).toHaveLength(1)
})
