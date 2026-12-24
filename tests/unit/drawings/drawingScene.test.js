/**
 * What the app lays out itself where dxf-viewer falls short: attributes, splines.
 */
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { block, dxfFile, extent, font, layer, line, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const read = (parts) => readDxf(dxfFile(parts), font)

describe('a block\'s attribute', () => {
	const LAYERS = [layer('0'), layer('A', 1), layer('B', 3)]
	const tag = block('TAG', [line([-1, -1], [1, -1])])
	const insert = [0, 'INSERT', 5, 'AA', 8, 'B', 66, 1, 2, 'TAG', 10, 0, 20, 0, 30, 0]
	const attribute = (groups) => [0, 'ATTRIB', 5, 'AB', 330, 'AA', ...groups, 10, 0, 20, 0, 30, 0, 40, 10, 1, 'E12', 2, 'NO', 70, 0]
	const letters = async (groups, layers = LAYERS) => {
		const content = await read({ layers, blocks: [tag], entities: [insert, attribute(groups), [0, 'SEQEND']] })
		return { content, letters: ofType(content.primitives, 'TRIANGLE') }
	}

	test('is narrowed by its width factor, and keeps its height', async () => {
		const text = await read({ entities: [[0, 'TEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 41, 0.7, 1, 'E12']] })

		const found = extent((await letters([8, 'A', 41, 0.7])).letters)

		found.flat().forEach((value, i) => expect(value).toBeCloseTo(extent(text.primitives).flat()[i], 4))
	})

	test('is on its own layer, in its own colour', async () => {
		const { letters: found, content } = await letters([8, 'A', 62, 5])

		expect(found[0]).toMatchObject({ layer: 'A', color: 0x0000ff })
		expect(content.primitives.find(({ type }) => type === 'POLYLINE').layer).toBe('B')
	})

	test('is off when its layer is', async () => {
		const { content } = await letters([8, 'A'], [layer('0'), layer('A', -1), layer('B', 3)])

		expect(buildDrawing(content).children.map(({ name, visible }) => [name, visible]).sort()).toEqual([['A', false], ['B', true]])
	})

	test('on layer 0, or coloured by its block, takes what the block is placed with', async () => {
		expect((await letters([8, '0'])).letters[0]).toMatchObject({ layer: 'B', color: 0x00ff00 })
		expect((await letters([8, 'A', 62, 0])).letters[0]).toMatchObject({ layer: 'A', color: 0x00ff00 })
	})

	test('of several lines is read up to the text object inside it', async () => {
		// The object's own groups, which are not the attribute's: a 70 that would hide it
		const embedded = [101, 'Embedded Object', 70, 1, 10, 500, 20, 500, 30, 0, 40, 99, 1, '']
		const { content } = await letters([8, 'A'])
		const multiline = await read({ layers: LAYERS, blocks: [tag], entities: [insert, [...attribute([8, 'A']), ...embedded], [0, 'SEQEND']] })

		expect(multiline.primitives).toEqual(content.primitives)
	})
})
