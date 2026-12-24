/**
 * Arabic, Persian and Hebrew in a drawing: letters joined, words from right to left, and
 * numbers and Latin inside them in their own order.
 */
import { asSeen, lineAsSeen } from '../../../src/drawings/rightToLeft.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { dxfFile, extent, font, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const codes = (text) => [...text].map((char) => char.codePointAt(0).toString(16)).join(' ')

describe('a line as it is seen', () => {
	test('an Arabic word is joined, and starts at the right', () => {
		// Kitchen: khah final, beh medial, tah medial, meem initial
		expect(codes(lineAsSeen('مطبخ'))).toBe('fea6 fe92 fec4 fee3')
	})

	test('letters that don\'t join the next one break the word there', () => {
		// Door, and window's zay: alef, reh and dal end a joined run
		expect(codes(lineAsSeen('باب'))).toBe('fe8f fe8e fe91')
		expect(codes(lineAsSeen('دار'))).toBe('fead fe8d fea9')
	})

	test('lam and alef are one letter, and marks don\'t part what they sit on', () => {
		expect(codes(lineAsSeen('لا'))).toBe('fefb')
		expect(codes(lineAsSeen('سلام'))).toBe('fee1 fefc feb3')
		// Fatha on the beh; in the order drawn it comes just before it, over the same place
		expect(codes(lineAsSeen('بَب'))).toBe('fe90 64e fe91')
	})

	test('Persian letters have their forms', () => {
		// peh initial, final yeh; gaf; Persian digits stay in order
		expect(codes(lineAsSeen('پی'))).toBe('fbfd fb58')
		expect(codes(lineAsSeen('گچ'))).toBe('fb7b fb94')
		expect(lineAsSeen('اتاق ۱۲').startsWith('۱۲ ')).toBe(true)
	})

	test('numbers keep their order, at the left of the word before them', () => {
		expect(lineAsSeen('غرفة 12').startsWith('12 ')).toBe(true)
		expect(lineAsSeen('مساحة 24.50 م').slice(2)).toMatch(/^24\.50 /)
		expect(lineAsSeen('חדר 3A')).toBe('3A רדח')
	})

	test('Hebrew runs from right to left, brackets facing the right way', () => {
		expect(lineAsSeen('שלום')).toBe('םולש')
		expect(lineAsSeen('שלום (א)')).toBe('(א) םולש')
	})

	test('a Latin line with an Arabic word stays a Latin line', () => {
		expect(codes(lineAsSeen('ROOM باب 7'))).toBe('52 4f 4f 4d 20 37 20 fe8f fe8e fe91')
		expect(lineAsSeen('ROOM שלום X')).toBe('ROOM םולש X')
	})

	test('text without any of it, and text stored as it is seen, is left alone', () => {
		expect(lineAsSeen('Ø12 (typ.) %')).toBe('Ø12 (typ.) %')
		expect(lineAsSeen('\uFEA6\uFE92\uFEC4\uFEE3')).toBe('\uFEA6\uFE92\uFEC4\uFEE3')
	})

	test('says which character each comes from', () => {
		expect(asSeen([...'אב1']).map(({ from }) => from)).toEqual([2, 1, 0])
	})
})

describe('in a drawing', () => {
	const read = async (entity) => ofType((await readDxf(dxfFile({ entities: [entity] }), font)).primitives, 'TRIANGLE')
	const text = (value) => read([0, 'TEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 1, value])
	const mtext = (value, width = 0, ...groups) => read([0, 'MTEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 41, width, 71, 1, 1, value, ...groups])
	/** What is drawn for text already in the order and the shapes it is seen in. */
	const KITCHEN = '\uFEA6\uFE92\uFEC4\uFEE3'

	test('a TEXT is joined and ordered, written plainly or in escapes', async () => {
		const seen = await text(KITCHEN)

		expect(await text('مطبخ')).toEqual(seen)
		expect(await text('\\U+0645\\U+0637\\U+0628\\U+062E')).toEqual(seen)
	})

	test('an MTEXT too, around its formatting', async () => {
		expect(await mtext('{\\fArial|b0;مطبخ}')).toEqual(await mtext(KITCHEN))
	})

	test('an MTEXT breaks at its width, its first words on its first line', async () => {
		const lines = await mtext('مطبخ باب', 40)
		const top = lines.filter(({ vertices }) => vertices.every(([, y]) => y > -15))

		expect(extent(lines)[1][0]).toBeLessThan(-20)
		expect(top).toEqual(await mtext(KITCHEN))
	})

	test('colours in an MTEXT stay with their words', async () => {
		const coloured = await mtext('مطبخ \\C1;باب')
		const [[left]] = extent(coloured.filter(({ color }) => color === 0xff0000))
		const [[first]] = extent(coloured.filter(({ color }) => color !== 0xff0000))

		expect(left).toBeLessThan(first)
	})
})
