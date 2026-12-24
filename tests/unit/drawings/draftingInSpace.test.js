/**
 * A plan or a survey with something in three dimensions in it opens as a model, and keeps
 * its text, dimensions, hatches and points, each where it lies in space.
 */
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { getGeometryStats } from '../../../src/utils/modelMeasures.js'
import { areaOf, block, dxfFile, extent, font, layer, line, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const read = (parts) => readDxf(dxfFile(parts), font)
const face = (...corners) => [0, '3DFACE', 8, 'CHAIR', ...corners.flatMap(([x, y, z], i) => [10 + i, x, 20 + i, y, 30 + i, z])]
const CHAIR = block('CHAIR', [face([0, 0, 0], [1, 0, 0], [1, 1, 1], [0, 1, 1])])
const insert = (name, [x, y, z = 0], ...groups) => [0, 'INSERT', 8, '0', 2, name, 10, x, 20, y, 30, z, ...groups]
const text = (value, [x, y, z = 0], ...groups) => [0, 'TEXT', 8, 'NOTES', 10, x, 20, y, 30, z, 40, 2, 1, value, ...groups]
const hatch = (z) => [0, 'HATCH', 8, '0', 10, 0, 20, 0, 30, z, 210, 0, 220, 0, 230, 1, 2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 1, 93, 4,
	72, 1, 10, 20, 20, 0, 11, 24, 21, 0, 72, 1, 10, 24, 20, 0, 11, 24, 21, 5, 72, 1, 10, 24, 20, 5, 11, 20, 21, 5, 72, 1, 10, 20, 20, 5, 11, 20, 21, 0, 97, 0, 75, 0, 76, 1, 98, 0]
const drafted = ({ primitives }) => primitives.filter(({ drafting }) => drafting)
const rounded = (ranges) => ranges.flat().map((v) => Math.round(v * 100) / 100 + 0)

test('a plan with a chair keeps its text, its dimension and its point', async () => {
	const walls = line([0, 0], [40, 0])
	const point = [0, 'POINT', 8, 'SURVEY', 10, 7, 20, 8, 30, 0.5]
	const dimension = [0, 'DIMENSION', 8, '0', 10, 0, 20, 10, 30, 0, 11, 5, 21, 10, 31, 0, 70, 1, 13, 0, 23, 0, 33, 0, 14, 10, 24, 0, 34, 0]
	const layers = [layer('0'), layer('NOTES', 1), layer('CHAIR', 3)]
	const plan = await read({ layers, entities: [walls, text('KITCHEN', [5, 5]), point, dimension] })
	const furnished = await read({ layers, blocks: [CHAIR], entities: [walls, text('KITCHEN', [5, 5]), point, dimension, insert('CHAIR', [30, 5])] })

	expect([plan.flat, furnished.flat]).toEqual([true, false])
	const words = drafted(furnished).filter(({ type }) => type === 'TRIANGLE')
	expect(words.length).toBe(ofType(plan.primitives, 'TRIANGLE').length)
	expect(rounded(extent(words).slice(0, 2))).toEqual(rounded(extent(ofType(plan.primitives, 'TRIANGLE'))))
	expect(extent(words)[2]).toEqual([0, 0])
	expect(new Set(words.filter(({ color }) => color === 0xff0000).map((p) => p.layer))).toEqual(new Set(['NOTES']))
	expect(ofType(furnished.primitives, 'POINT')).toMatchObject([{ layer: 'SURVEY', vertices: [[7, 8, 0.5]] }])
})

test('each is at its own height, and one without any is no lower than the model', async () => {
	const terrain = face([0, 0, 300], [50, 0, 300], [50, 50, 320], [0, 50, 320])
	const survey = await read({ entities: [terrain, text('312.4', [5, 5, 312.4]), hatch(305)] })
	const plain = await read({ entities: [terrain, text('NORTH', [5, 5])] })

	const [words, area] = [drafted(survey).filter(({ layer: on }) => on === 'NOTES'), drafted(survey).filter(({ layer: on }) => on === '0')]
	expect(extent(words)[2].map((z) => Math.round(z * 100) / 100)).toEqual([312.4, 312.4])
	expect(extent(area)[2]).toEqual([305, 305])
	expect(areaOf(area)).toBeCloseTo(20)
	expect(extent(drafted(plain))[2]).toEqual([300, 300])
})

test('text in a block goes where the block is put, on its layer and in its colour', async () => {
	const tag = block('TAG', [[0, 'TEXT', 8, '0', 62, 0, 10, 0, 20, 0, 30, 2, 40, 1, 1, 'A']])
	const model = await read({ blocks: [CHAIR, tag], layers: [layer('0'), layer('TAGS', 5)], entities: [insert('CHAIR', [0, 0]), insert('TAG', [10, 20, 3], 41, 2, 42, 2, 43, 2, 50, 90, 62, 1).map((v, i, all) => (all[i - 1] === 8 ? 'TAGS' : v))] })

	const words = drafted(model)
	const [x, y, z] = extent(words)
	expect(z).toEqual([7, 7])
	// Turned a quarter: its letters go up from the point, to its left
	expect(x[1]).toBeLessThanOrEqual(10.01)
	expect(x[0]).toBeGreaterThan(7.9)
	expect(y[0]).toBeGreaterThanOrEqual(19.99)
	expect(words.every(({ layer: on, color }) => on === 'TAGS' && color === 0xff0000)).toBe(true)
})

test('an attribute takes its insert\'s layer and colour, as in a drawing', async () => {
	const room = [...insert('CHAIR', [0, 0], 62, 1, 5, 'A1', 66, 1), 0, 'ATTRIB', 5, 'A2', 330, 'A1', 8, '0', 62, 0, 10, 3, 20, 4, 30, 1, 40, 2, 1, '12', 2, 'NO', 70, 0, 0, 'SEQEND']
	room[3] = 'ROOMS'
	const model = await read({ blocks: [CHAIR], layers: [layer('0'), layer('ROOMS', 3)], entities: [room] })

	const words = drafted(model)
	expect(extent(words)[2]).toEqual([1, 1])
	expect(words.every(({ layer: on, color }) => on === 'ROOMS' && color === 0xff0000)).toBe(true)
})

test('text on a wall stands on it', async () => {
	const TO_SOUTH = [210, 0, 220, -1, 230, 0]
	const mtext = [0, 'MTEXT', 8, '0', 10, 5, 20, 3, 30, 6, 40, 2, 41, 0, 71, 7, 1, 'DOOR', 11, 1, 21, 0, 31, 0, ...TO_SOUTH]
	const model = await read({ blocks: [CHAIR], entities: [insert('CHAIR', [0, 0]), text('DOOR', [5, 6, -3], ...TO_SOUTH), mtext] })

	for (const on of ['NOTES', '0']) {
		const [x, y, z] = extent(drafted(model).filter((p) => p.layer === on))
		expect(rounded([y])).toEqual([3, 3])
		expect(x[0]).toBeGreaterThanOrEqual(5)
		expect(z[0]).toBeGreaterThan(5.4)
		expect(z[1] - z[0]).toBeGreaterThan(1)
	}
})

test('a dimension is the file\'s block of it, lines and all', async () => {
	const dimension = [0, 'DIMENSION', 8, 'DIM', 2, '*D1', 10, 0, 20, 10, 30, 0, 11, 5, 21, 10, 31, 4, 70, 32]
	const drawn = block('*D1', [line([0, 10], [10, 10]), [0, 'MTEXT', 8, '0', 10, 5, 20, 11, 30, 0, 40, 1, 71, 5, 1, '10']])
	const model = await read({ blocks: [CHAIR, drawn], entities: [insert('CHAIR', [0, 0]), dimension] })

	expect(ofType(model.primitives, 'POLYLINE')).toMatchObject([{ layer: 'DIM', vertices: [[0, 10, 4], [10, 10, 4]] }])
	expect(extent(drafted(model).filter(({ type }) => type === 'TRIANGLE'))[2]).toEqual([4, 4])
})

test('a wide polyline has its width, and its line once', async () => {
	const band = [0, 'LWPOLYLINE', 8, 'WALLS', 90, 2, 70, 0, 43, 3, 38, 2, 10, 0, 20, 0, 10, 20, 20, 0]
	const model = await read({ blocks: [CHAIR], entities: [insert('CHAIR', [0, 0]), band] })

	expect(ofType(model.primitives, 'POLYLINE')).toMatchObject([{ vertices: [[0, 0, 2], [20, 0, 2]] }])
	expect(areaOf(drafted(model))).toBeCloseTo(60)
	expect(extent(drafted(model))[2]).toEqual([2, 2])
})

test('leaders and dimensions at several heights don\'t make a model of a drawing', async () => {
	const leader = (z) => [0, 'LEADER', 8, '0', 71, 1, 72, 0, 76, 2, 10, 0, 20, 0, 30, z, 10, 30, 20, 0, 30, z]
	const drawing = await read({ entities: [line([0, 0], [40, 0]), text('A', [1, 1]), leader(0), leader(9)] })

	expect(drawing.flat).toBe(true)
})

test('wires in space with a multileader\'s note stay a model', async () => {
	const pipes = [line([0, 0, 0], [10, 0, 0]), line([10, 0, 0], [10, 0, 10]), line([10, 0, 10], [10, 10, 20])]
	const note = [0, 'MULTILEADER', 100, 'AcDbEntity', 8, '0', 100, 'AcDbMLeader', 170, 1, 300, 'CONTEXT_DATA{', 140, 1, 41, 1, 290, 1, 304, 'PIPE', 12, 14, 22, 0, 32, 5, 171, 1,
		302, 'LEADER{', 10, 13, 20, 0, 30, 5, 304, 'LEADER_LINE{', 10, 10, 20, 0, 30, 5, 305, '}', 303, '}', 301, '}']
	const model = await read({ entities: [...pipes, note] })

	expect(model.flat).toBe(false)
	expect(extent(drafted(model).filter(({ type }) => type === 'TRIANGLE'))[2]).toEqual([5, 5])
	expect(extent(model.primitives.filter(({ drafting }) => !drafting))[2]).toEqual([0, 20])
})

test('points the file says not to show aren\'t shown', async () => {
	const point = [0, 'POINT', 8, '0', 10, 7, 20, 8, 30, 0.5]
	const model = await read({ header: [9, '$PDMODE', 70, 1], blocks: [CHAIR], entities: [insert('CHAIR', [0, 0]), point] })

	expect(model.flat).toBe(false)
	expect(ofType(model.primitives, 'POINT')).toEqual([])
})

test('is legible, not lit, and not counted among the model\'s surfaces', async () => {
	const root = buildDrawing(await read({ blocks: [CHAIR], entities: [insert('CHAIR', [0, 0]), text('KITCHEN', [5, 5])] }))
	const materials = {}
	root.traverse((child) => {
		if (child.isMesh) {
			materials[child.parent.name] = child.material.type
		}
	})

	expect(materials).toEqual({ CHAIR: 'MeshStandardMaterial', NOTES: 'MeshBasicMaterial' })
	expect(getGeometryStats(root)).toMatchObject({ faces: 2, meshes: 1 })
})
