/**
 * Which of the slices in fonts-cjk/ holds a character, and whether the map is true to the
 * fonts it was written from.
 */
import fs from 'node:fs'
import path from 'node:path'
import opentype from 'opentype.js'
import { slicesFor, sliceCodePoints } from '../../../src/drawings/cjkSlices.js'
import { NAMES } from '../../../src/drawings/cjkSlices.data.js'

const FONTS = path.resolve(__dirname, '../../../fonts-cjk')

describe('slicesFor', () => {
	test('finds Simplified and Traditional Han, kana and Hangul', () => {
		for (const char of ['中', '國', 'の', 'ネ', '한', 'ㄱ']) {
			expect(slicesFor([char])).toHaveLength(1)
		}
	})

	test('finds what the Chinese font lacks in the Japanese and Korean ones', () => {
		// Half-width katakana (ﾅｯﾄ, a nut), kanji such as 楕 (楕円, an ellipse), Korean Hanja
		// as EUC-KR decodes them, and unit symbols
		// (and two Bopomofo tone marks, the only characters below Hangul that DejaVu lacks)
		for (const char of ['ﾅ', 'ﾈ', '楕', '罫', '糎', '豈', '㎥', '㎾', 'ヸ', '˪', '˫']) {
			expect([char, slicesFor([char]).length]).toEqual([char, 1])
		}
	})

	test('takes each character from the first font that has it: Chinese, Japanese, Korean', () => {
		expect(slicesFor(['語'])[0]).toMatch(/^sc-\d+$/)
		expect(slicesFor(['ﾅ'])[0]).toMatch(/^jp-\d+$/)
		expect(slicesFor(['글'])[0]).toMatch(/^kr-\d+$/)
	})

	test('names each slice once, in the order fonts are looked in', () => {
		const slices = slicesFor(['글', '中', '中', '文', '한'])

		expect(new Set(slices).size).toBe(slices.length)
		expect(slices.findIndex((name) => name.startsWith('kr-'))).toBeGreaterThan(slices.findLastIndex((name) => name.startsWith('sc-')))
	})

	test('has nothing for Latin, or for characters no slice holds', () => {
		expect(slicesFor(['A', 'ø', 'Ω'])).toEqual([])
		expect(slicesFor(['\u{20000}', '😀'])).toEqual([])
	})
})

describe('the map', () => {
	test('gives every slice some characters', () => {
		for (const name of NAMES) {
			expect(sliceCodePoints(name).length).toBeGreaterThan(0)
		}
	})

	test('gives a slice the characters its font has, all of them', () => {
		const wrong = []
		for (const name of NAMES) {
			const font = opentype.parse(new Uint8Array(fs.readFileSync(path.join(FONTS, `${name}.woff`))).buffer)
			const map = font.tables.cmap.glyphIndexMap
			const own = new Set(sliceCodePoints(name))
			wrong.push(...[...own].filter((point) => !map[point]).map((point) => `${name} lacks U+${point.toString(16)}`))
			// One it has and is never asked for is only in the package's way
			wrong.push(...Object.keys(map).filter((point) => !own.has(Number(point))).map((point) => `${name} has U+${Number(point).toString(16)}`))
		}

		expect(wrong).toEqual([])
	})
})
