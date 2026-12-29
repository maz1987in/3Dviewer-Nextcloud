/**
 * A column break (\N) in a drawing's text. The columns are drawn as one, so what comes after a
 * break is on the next line; a break that nothing comes after isn't seen.
 */
import { textChars } from '../../../src/drawings/drawingFonts.js'
import { parseDxf } from '../../../src/drawings/dxfEntities.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { block, dxfFile, font } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const insert = [0, 'INSERT', 8, '0', 2, 'B', 10, 0, 20, 0, 30, 0]
const parsed = (entity) => parseDxf(new TextDecoder().decode(dxfFile({ entities: [entity] }))).dxf
const mtext = (value, attachment = 1) => [0, 'MTEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 41, 0, 71, attachment, 1, value]
const drawn = async (entities, blocks = []) => (await readDxf(dxfFile({ entities, blocks }), font)).primitives
const same = async (value, as, attachment) => {
	const expected = await drawn([mtext(as, attachment)])
	expect(expected.length).toBeGreaterThan(0)
	expect(await drawn([mtext(value, attachment)])).toEqual(expected)
}

test('starts a new line', () => same('AB\\NCD', 'AB\\PCD'))

test('at the end of the text shows nothing, and moves nothing', async () => {
	await same('AB\\N', 'AB')
	await same('{AB\\N}', '{AB}')
	await same('AB\\N\\N ', 'AB ')
	await same('AB\\NCD\\N', 'AB\\PCD', 7)
})

test('is not one after a backslash of the text itself', () => same('A\\\\NB', 'A\\\\{}NB'))

test('in a block and in a dimension\'s own text', async () => {
	expect(await drawn([insert], [block('B', [mtext('AB\\NCD')])])).toEqual(await drawn([insert], [block('B', [mtext('AB\\PCD')])]))

	const dimension = (text) => [0, 'DIMENSION', 8, '0', 10, 0, 20, 10, 30, 0, 11, 5, 21, 10, 31, 0, 70, 0, 1, text, 13, 0, 23, 0, 33, 0, 14, 10, 24, 0, 34, 0, 50, 0]
	expect(parsed(dimension('AB\\NCD\\N')).entities[0].text).toBe('AB CD')
})

test('asks for no letter of its own', () => {
	expect([...textChars(parsed(mtext('AB\\NCD\\N')))].sort()).toEqual(['A', 'B', 'C', 'D'])
})

test('a text of very many is read at once', () => {
	const start = performance.now()
	parsed(mtext(`${'\\N'.repeat(200000)}A${'\\N'.repeat(200000)}`))
	expect(performance.now() - start).toBeLessThan(5000)
})
