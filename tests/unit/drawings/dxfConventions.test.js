/**
 * What DXF files take for granted and dxf-viewer doesn't know: angles that ignore the
 * drawing's base angle, points marked in a share of the view, layers used without being
 * declared.
 */
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { dxfFile, extent, font, layer, line, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

describe('a drawing whose zero angle is north ($ANGBASE 90)', () => {
	const arc = [0, 'ARC', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 50, 0, 51, 90]
	const ellipse = [0, 'ELLIPSE', 8, '0', 10, 0, 20, 0, 30, 0, 11, 10, 21, 0, 31, 0, 40, 0.5, 41, 0, 42, Math.PI / 2]
	// Half a disc: an arc from 0 to 180 degrees, and the line back
	const hatch = [0, 'HATCH', 8, '0', 10, 0, 20, 0, 30, 0, 2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 1, 93, 2,
		72, 2, 10, 0, 20, 0, 40, 10, 50, 0, 51, 180, 73, 1, 72, 1, 10, -10, 20, 0, 11, 10, 21, 0, 97, 0, 75, 0, 76, 1, 98, 0]

	test.each([['an arc', arc, [[0, 10], [0, 10]]], ['part of an ellipse', ellipse, [[0, 10], [0, 5]]], ['a hatch edged by an arc', hatch, [[-10, 10], [0, 10]]]])('has %s where it is without', async (_, entity, expected) => {
		for (const header of [[], [9, '$ANGBASE', 50, 90, 9, '$ANGDIR', 70, 1]]) {
			const { primitives } = await readDxf(dxfFile({ header, entities: [entity] }), font)

			const found = extent(primitives)
			found.flat().forEach((value, i) => expect(value).toBeCloseTo(expected.flat()[i], 4))
		}
	})
})

describe('points', () => {
	const pointAt = [0, 'POINT', 8, '0', 10, 5, 20, 5, 30, 0]
	const read = (mode, size) => readDxf(dxfFile({ header: [9, '$PDMODE', 70, mode, 9, '$PDSIZE', 40, size], entities: [pointAt] }), font)

	test.each([[2, 0], [3, 0], [34, 0], [35, 0], [33, 0], [35, -3]])('of style %s sized %s, a share of the view, are dots', async (mode, size) => {
		const { primitives } = await read(mode, size)

		expect(primitives.map(({ type, vertices }) => [type, vertices])).toEqual([['POINT', [[5, 5]]]])
	})

	test('with a size of their own keep their symbol, and style 1 draws none', async () => {
		expect(extent((await read(3, 2)).primitives)).toEqual([[4, 6], [4, 6]])
		expect((await read(1, 0)).primitives).toEqual([])
	})
})

describe('layers the file uses but doesn\'t declare', () => {
	const read = (parts) => readDxf(dxfFile(parts), font)

	test('are layers of their own, in white', async () => {
		const content = await read({ entities: [line([0, 0], [1, 0], 'CUT'), line([0, 1], [1, 1], 'ENGRAVE')] })

		expect(content.primitives.map(({ layer: name, color }) => [name, color])).toEqual([['CUT', 0xffffff], ['ENGRAVE', 0xffffff]])
		expect([...content.layers]).toEqual([['CUT', true], ['ENGRAVE', true]])
		expect(buildDrawing(content).children.map(({ name }) => name)).toEqual(['CUT', 'ENGRAVE'])
	})

	test('a name in other capitals is the declared layer', async () => {
		const content = await read({ layers: [layer('0'), layer('CUT', 1)], entities: [line([0, 0], [1, 0], 'CUT'), line([0, 1], [1, 1], 'Cut')] })

		expect(content.primitives.map(({ layer: name, color }) => [name, color])).toEqual([['CUT', 0xff0000], ['CUT', 0xff0000]])
		expect([...content.layers.keys()]).toEqual(['0', 'CUT'])
	})

	test('what a file declares it keeps', async () => {
		const content = await read({ layers: [layer('0'), layer('OFF', -3)], entities: [line([0, 0], [1, 0], 'OFF')] })

		expect(ofType(content.primitives, 'POLYLINE')[0]).toMatchObject({ layer: 'OFF', color: 0x00ff00 })
		expect(content.layers.get('OFF')).toBe(false)
	})
})
