/**
 * Notes, view links and fits are saved from the middle of a drawing as version 3.27.1 drew
 * it. What is drawn since, or drawn otherwise, leaves them where they were in the file.
 */
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { block, dxfFile, font, layer, line } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const read = (parts) => readDxf(dxfFile({ layers: [layer('0'), layer('WALLS'), layer('SOLID')], ...parts }), font)
// 100 by 50, its middle at 50, 25
const walls = [line([0, 0], [100, 0], 'WALLS'), line([100, 0], [100, 50], 'WALLS')]
/** Where the walls are in the model, which is where a note on them is saved. */
const saved = (content) => [...buildDrawing(content).children.find(({ name }) => name === 'WALLS').children[0].geometry.attributes.position.array]
const face = (...corners) => [0, '3DFACE', 8, 'SOLID', ...corners.flatMap(([x, y, z], i) => [10 + i, x, 20 + i, y, 30 + i, z])]
const ramp = face([0, 0, 0], [10, 0, 0], [10, 10, 8], [0, 10, 8])
const knots = (...values) => values.flatMap((value) => [40, value])

const LEADER = [0, 'LEADER', 8, '0', 71, 1, 72, 0, 76, 2, 10, 100, 20, 50, 30, 0, 10, 180, 20, 90, 30, 0]
const TRACE = [0, 'TRACE', 8, '0', 10, 0, 20, 0, 30, 60, 11, 200, 21, 0, 31, 60, 12, 0, 22, 9, 32, 60, 13, 200, 23, 9, 33, 60]
const POINT = [0, 'POINT', 8, '0', 10, -70, 20, 8, 30, 40]
const TEXT = [0, 'TEXT', 8, '0', 10, 0, 20, -60, 30, 0, 40, 10, 1, 'TITLE BLOCK']
const WIDE = [0, 'LWPOLYLINE', 8, '0', 90, 2, 70, 0, 10, 0, 20, 0, 40, 40, 41, 0, 10, 0, 20, 50]

test('a drawing that nothing of is new in has no origin of its own', async () => {
	expect((await read({ entities: walls })).origin).toBeNull()
})

test.each([
	['a leader', [LEADER]],
	['a trace', [TRACE]],
	['a width', [WIDE]],
])('%s outside the walls leaves them where they are', async (_, entities) => {
	expect(saved(await read({ entities: [...walls, ...entities] }))).toEqual(saved(await read({ entities: walls })))
})

test('a drawing on a sheet stays in view when all else there is is a leader', async () => {
	const sheet = walls.map((wall) => [...wall, 67, 1])
	const content = await read({ entities: [...sheet, LEADER] })

	expect(content.primitives.filter((p) => p.layer === 'WALLS')).toHaveLength(2)
	expect(saved(content)).toEqual(saved(await read({ entities: sheet })))
})

test('and so do text, points, leaders and traces around a model', async () => {
	const plain = await read({ entities: [...walls, ramp] })
	const labelled = await read({ entities: [...walls, ramp, TEXT, POINT, LEADER, TRACE] })

	expect([plain.flat, labelled.flat]).toEqual([false, false])
	expect(labelled.primitives.length).toBeGreaterThan(plain.primitives.length)
	expect(saved(labelled)).toEqual(saved(plain))
})

// The middles that the code of 3.27.1 gave for these files
describe('what was drawn otherwise', () => {
	const tag = (...groups) => [0, 'INSERT', 5, 'A1', 8, '0', 2, 'T', 10, 5, 20, 45, 30, 0, 66, 1, 0, 'ATTRIB', 5, 'A2', 330, 'A1', 8, '0', 10, 5, 20, 45, 30, 0, 40, 20, 1, 'ROOM', 2, 'N', 70, 0, ...groups, 0, 'SEQEND']
	const blocks = [block('T', [line([0, 0], [1, 0])])]
	const spline = (...weights) => [0, 'SPLINE', 8, '0', 70, 12, 71, 2, 72, 6, 73, 3, 74, 0, ...knots(0, 0, 0, 1, 1, 1), ...weights.flatMap((w) => [41, w]), 10, 0, 20, 0, 30, 0, 10, 50, 20, 200, 30, 0, 10, 100, 20, 0, 30, 0]
	const arc = [0, 'ARC', 8, '0', 10, 50, 20, 25, 30, 0, 40, 200, 50, 0, 51, 90]
	const dots = [[9, '$PDMODE', 70, 3, 9, '$PDSIZE', 40, 0], [0, 'POINT', 8, '0', 10, 400, 20, 0, 30, 0]]

	test.each([
		['an attribute with a width factor', { blocks, entities: [...walls, tag(41, 0.7)] }, [50, 29.715716, 0]],
		['an attribute with an embedded object', { blocks, entities: [...walls, tag(101, 'Embedded Object', 10, 5, 20, 300, 30, 0, 40, 8, 1, 'NOTE')] }, [50, 154.12326, 0]],
		['a rational spline', { entities: [...walls, spline(1, 9, 1)] }, [50, 50, 0]],
		['an arc with a base angle', { header: [9, '$ANGBASE', 50, 90], entities: [...walls, arc] }, [-24.999657, 69.592304, 0]],
		['a point sized by the view', { header: dots[0], entities: [...walls, dots[1]] }, [50, 25, 0]],
		['text from right to left', { entities: [...walls, [0, 'TEXT', 8, '0', 10, 90, 20, 0, 30, 0, 40, 30, 1, 'سلام لا']] }, [120.154625, 19.913737, 0]],
		['a rational spline in a model', { entities: [...walls, ramp, spline(1, 9, 1)] }, [50, 50, 4]],
	])('%s', async (_, parts, origin) => {
		const [x, y, z] = saved(await read(parts))

		expect(x).toBeCloseTo(-origin[0], 4)
		expect(y).toBeCloseTo(-origin[1], 4)
		expect(z).toBeCloseTo(-origin[2], 4)
	})
})
