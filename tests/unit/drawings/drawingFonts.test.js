/**
 * The characters a drawing's text has, and the fonts loaded to draw them: DejaVu, and only
 * for what DejaVu lacks, the fallback.
 */
import fs from 'node:fs'
import path from 'node:path'
import opentype from 'opentype.js'
import { drawingFonts, textChars } from '../../../src/drawings/drawingFonts.js'
import { logger } from '../../../src/utils/logger.js'

const DEJAVU = path.resolve(__dirname, '../../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf')
const dejavu = opentype.parse(new Uint8Array(fs.readFileSync(DEJAVU)).buffer)
const loadFont = async () => dejavu

const drawing = (entities, blocks = {}) => ({ entities, blocks })
const chars = (dxf) => [...textChars(dxf)].sort()

describe('textChars', () => {
	test('reads TEXT, ATTRIB and ATTDEF text, and nothing of other entities', () => {
		const dxf = drawing([
			{ type: 'TEXT', text: 'ab' },
			{ type: 'ATTRIB', text: 'c' },
			{ type: 'ATTDEF', text: 'd' },
			{ type: 'LINE', layer: 'f' },
		])

		expect(chars(dxf)).toEqual(['a', 'b', 'c', 'd'])
	})

	test('reads a dimension\'s measured value, which is no text of the file, and its own text', () => {
		expect(chars(drawing([{ type: 'DIMENSION' }]))).toEqual(expect.arrayContaining([...'0123456789.']))
		expect(chars(drawing([{ type: 'DIMENSION', text: '<> 寸' }]))).toEqual(expect.arrayContaining(['寸']))
	})

	test('reads the suffix a dimension style or the file gives measured values', () => {
		const dxf = {
			...drawing([{ type: 'DIMENSION', xdata: { ACAD: { DSTYLE: { values: [{ code: 1070, value: 3 }, { code: 1000, value: '<> 公尺' }] } } } }]),
			header: { $DIMPOST: '<> 毫米' },
			tables: { dimstyle: { dimStyles: { ISO: { name: 'ISO', DIMPOST: 'mm' }, KS: { name: 'KS', DIMPOST: '<> 밀리' } } } },
		}

		expect(chars(dxf)).toEqual(expect.arrayContaining(['毫', '米', '公', '尺', 'm', '밀', '리']))
	})

	test('reads no dimension suffix when the drawing has no dimension', () => {
		const dxf = { ...drawing([{ type: 'LINE' }]), header: { $DIMPOST: '毫米' }, tables: { dimstyle: { dimStyles: { KS: { name: 'KS', DIMPOST: '밀리' } } } } }

		expect(chars(dxf)).toEqual([])
	})

	test('reads MTEXT without its formatting codes', () => {
		expect(chars(drawing([{ type: 'MTEXT', text: '{\\C1;中}\\P文' }]))).toEqual(['中', '文'])
	})

	test('reads the characters DXF writes as \\U+ codes', () => {
		expect(chars(drawing([{ type: 'TEXT', text: '\\U+4E2D' }]))).toEqual(['中'])
	})

	test('reads the text in blocks', () => {
		expect(chars(drawing([], { title: { name: 'title', entities: [{ type: 'TEXT', text: '한' }] } }))).toEqual(['한'])
	})

	test('leaves out control characters, and an entity with no text', () => {
		expect(chars(drawing([{ type: 'TEXT', text: 'a\tb' }, { type: 'TEXT' }]))).toEqual(['a', 'b'])
	})
})

describe('drawingFonts', () => {
	test('loads nothing for a drawing without text', async () => {
		const load = jest.fn(loadFont)
		const fallback = jest.fn(async () => [])

		expect(await drawingFonts(drawing([{ type: 'LINE' }]), load, fallback)).toBeNull()
		expect(load).not.toHaveBeenCalled()
		expect(fallback).not.toHaveBeenCalled()
	})

	test('is DejaVu alone when DejaVu has every character', async () => {
		const fallback = jest.fn(async () => [])

		expect(await drawingFonts(drawing([{ type: 'TEXT', text: 'Ø12 ß Ελλ' }]), loadFont, fallback)).toEqual([dejavu])
		expect(fallback).not.toHaveBeenCalled()
	})

	test('asks the fallback for only what DejaVu lacks, and puts DejaVu first', async () => {
		const cjk = { name: 'cjk' }
		const fallback = jest.fn(async () => [cjk])

		const fonts = await drawingFonts(drawing([{ type: 'TEXT', text: 'M8 日本語' }]), loadFont, fallback)

		expect(fonts).toEqual([dejavu, cjk])
		expect(fallback.mock.calls[0][0].sort()).toEqual(['日', '本', '語'].sort())
	})

	test('keeps DejaVu when the fallback fails', async () => {
		const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {})

		expect(await drawingFonts(drawing([{ type: 'TEXT', text: 'M8 日本語' }]), loadFont, async () => { throw new Error('404') })).toEqual([dejavu])
		expect(warn).toHaveBeenCalled()
		warn.mockRestore()
	})

	test('is DejaVu alone without a fallback', async () => {
		expect(await drawingFonts(drawing([{ type: 'TEXT', text: '日本語' }]), loadFont)).toEqual([dejavu])
	})

	test('is nothing when DejaVu can\'t be loaded, so the drawing opens without its text', async () => {
		const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {})
		const fallback = jest.fn(async () => [])

		expect(await drawingFonts(drawing([{ type: 'TEXT', text: '日本' }]), async () => { throw new Error('404') }, fallback)).toBeNull()
		expect(fallback).not.toHaveBeenCalled()
		expect(warn).toHaveBeenCalled()
		warn.mockRestore()
	})
})
