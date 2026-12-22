/**
 * DXF files as lines and triangles: what dxf-viewer lays out, what the app adds to it
 * (binary files, old code pages, rows of blocks, models in space), and what is not a DXF.
 */
import fs from 'node:fs'
import path from 'node:path'
import opentype from 'opentype.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { readDxfText } from '../../../src/drawings/dxfText.js'
import { slicesFor } from '../../../src/drawings/cjkSlices.js'
import { logger } from '../../../src/utils/logger.js'

const FIXTURES = path.resolve(__dirname, '../../fixtures/drawings')
const FONT = path.resolve(__dirname, '../../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf')
const CJK = path.resolve(__dirname, '../../../fonts-cjk')

const bytes = (file) => new Uint8Array(fs.readFileSync(file)).buffer
const fixture = (name) => bytes(path.join(FIXTURES, name))
const font = async () => opentype.parse(bytes(FONT))
const read = (name, loadFont = font) => readDxf(fixture(name), loadFont)
/** The fallback the DXF loader gives: the slices of fonts-cjk/ that hold the characters. */
const cjk = async (chars) => slicesFor(chars).map((name) => opentype.parse(bytes(path.join(CJK, `${name}.woff`))))

/** A DXF of entities, each a list of group code and value pairs. */
function dxf(entities, header = []) {
	const groups = [0, 'SECTION', 2, 'HEADER', ...header, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', ...entities.flat(), 0, 'ENDSEC', 0, 'EOF']
	return new TextEncoder().encode(groups.join('\n') + '\n').buffer
}
const line = (from, to, layer = '0') => [0, 'LINE', 8, layer, 10, from[0], 20, from[1], 30, from[2] ?? 0, 11, to[0], 21, to[1], 31, to[2] ?? 0]

function extent(primitives) {
	const axes = primitives[0].vertices[0].length
	return Array.from({ length: axes }, (_, axis) => {
		const values = primitives.flatMap(({ vertices }) => vertices.map((v) => v[axis]))
		return [Math.min(...values), Math.max(...values)]
	})
}
const onLayer = ({ primitives }, name, type) => primitives.filter((p) => p.layer === name && p.type === type)

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

describe('a drawing', () => {
	let plate
	beforeAll(async () => { plate = await read('plate.dxf') })

	test('is flat, in the unit and on the layers the file names', () => {
		expect(plate.flat).toBe(true)
		expect(plate.unit).toBe(1)
		expect(plate.layers.get('OUTLINE')).toBe(true)
		expect(plate.layers.get('HIDDEN')).toBe(false)
	})

	test('keeps its measures: the holes are circles of radius 6 at their places', () => {
		const holes = onLayer(plate, 'HOLES', 'POLYLINE')

		expect(holes).toHaveLength(2)
		const [x, y] = extent([holes.find(({ vertices }) => vertices[0][0] < 50)])
		expect(x[0]).toBeCloseTo(9, 1)
		expect(x[1]).toBeCloseTo(21, 1)
		expect(y[0]).toBeCloseTo(24, 1)
		expect(y[1]).toBeCloseTo(36, 1)
		expect(holes[0].color).toBe(0xff0000)
	})

	test('a bulge in a polyline is an arc', () => {
		// The right edge, 60 high, bulges by half of its half: 15 out of the plate
		const [x] = extent(onLayer(plate, 'OUTLINE', 'POLYLINE'))

		expect(x[1]).toBeCloseTo(115, 0)
	})

	test('a block inserted in rows and columns is there every time', () => {
		const slots = plate.primitives.filter(({ type, vertices }) => {
			const [x, y] = type === 'POLYLINE' ? extent([{ vertices }]) : [[0, 0], [0, 0]]
			return Math.abs(x[1] - x[0] - 4) < 1e-6 && Math.abs(y[1] - y[0] - 2) < 1e-6
		})

		expect(slots.map(({ vertices }) => extent([{ vertices }]).map(([low]) => Math.round(low)).join()).sort())
			.toEqual(['11,5', '11,9', '17,5', '17,9', '5,5', '5,9'])
	})

	test('a spline given only by the points it goes through is drawn through them', () => {
		const all = plate.primitives.filter(({ type }) => type === 'POLYLINE').flatMap(({ vertices }) => vertices)

		for (const point of [[0, 70], [20, 80], [50, 70], [90, 85]]) {
			expect(Math.min(...all.map((v) => Math.hypot(v[0] - point[0], v[1] - point[1])))).toBeLessThan(1e-6)
		}
	})

	test('text is drawn as filled letters of its height', () => {
		const letters = onLayer(plate, 'NOTES', 'TRIANGLE')

		expect(letters.length).toBeGreaterThan(100)
		const [x, y] = extent(letters)
		expect(x[0]).toBeGreaterThan(29)
		expect(y[1]).toBeLessThan(48)
	})

	test('without its font it opens without its text', async () => {
		const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {})

		const bare = await read('plate.dxf', async () => { throw new Error('404') })

		expect(onLayer(bare, 'NOTES', 'TRIANGLE')).toEqual([])
		expect(onLayer(bare, 'HOLES', 'POLYLINE')).toHaveLength(2)
		expect(warn).toHaveBeenCalled()
		warn.mockRestore()
	})

	test('a binary file is the same drawing', async () => {
		const binary = await read('plate-binary.dxf')

		expect(binary.primitives.length).toBe(plate.primitives.length)
		expect(extent(binary.primitives).flat().map((v) => v.toFixed(3))).toEqual(extent(plate.primitives).flat().map((v) => v.toFixed(3)))
		expect(binary.unit).toBe(1)
	})

	test('what is only on a sheet is drawn too', async () => {
		const { primitives } = await read('paper.dxf')

		expect(extent(primitives.filter(({ type }) => type === 'POLYLINE'))).toEqual([[0, 10], [0, 5]])
	})

	test.each([[1, 25.4], [4, 1], [5, 10], [6, 1000], [0, null], [99, null]])('$INSUNITS %s is %s mm', async (code, unit) => {
		const found = await readDxf(dxf([line([0, 0], [1, 1])], [9, '$INSUNITS', 70, code]), font)

		expect(found.unit).toBe(unit)
	})

	test('a dimension drawn from its points alone, with no other text, shows its value', async () => {
		// No block of its own and no text: dxf-viewer lays out the value itself
		const dimension = [0, 'DIMENSION', 8, 'DIM', 10, 0, 20, 10, 30, 0, 11, 5, 21, 10, 31, 0, 70, 1, 13, 0, 23, 0, 33, 0, 14, 10, 24, 0, 34, 0]
		const loadFont = jest.fn(font)

		const { primitives } = await readDxf(dxf([line([0, 0], [10, 0]), dimension]), loadFont)

		expect(loadFont).toHaveBeenCalled()
		// "10.00" is many triangles; the arrowheads alone are two
		expect(primitives.filter(({ type }) => type === 'TRIANGLE').length).toBeGreaterThan(20)
	})

	test('the font is loaded only for text', async () => {
		const loadFont = jest.fn(font)

		await readDxf(dxf([line([0, 0], [1, 1])]), loadFont)

		expect(loadFont).not.toHaveBeenCalled()
	})
})

describe('text in Chinese, Japanese and Korean', () => {
	const letters = ({ primitives }) => primitives.filter(({ type }) => type === 'TRIANGLE')

	test('is drawn in its own letters, not as question marks', async () => {
		// 一 is one stroke across, so wide and flat; the question mark is tall
		const one = dxf([[0, 'TEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 1, '一']])
		const [[, , markHeight]] = [extent(letters(await readDxf(one, font)))].map(([x, y]) => [x, y, y[1] - y[0]])
		const [x, y] = extent(letters(await readDxf(one, font, cjk)))

		expect(x[1] - x[0]).toBeGreaterThan(5 * (y[1] - y[0]))
		expect(y[1] - y[0]).toBeLessThan(markHeight / 3)
	})

	test('asks the fallback for the characters DejaVu lacks, and nothing else', async () => {
		const fallback = jest.fn(cjk)

		await readDxf(fixture('japanese.dxf'), font, fallback)

		expect(fallback).toHaveBeenCalledTimes(1)
		expect([...fallback.mock.calls[0][0]].sort()).toEqual(['日', '本', '語'].sort())
	})

	test('is not looked for in a drawing in Latin and Greek', async () => {
		const fallback = jest.fn(cjk)

		await readDxf(fixture('plate.dxf'), font, fallback)

		expect(fallback).not.toHaveBeenCalled()
	})

	test('stays question marks when the fallback fails, and the rest of the text is drawn', async () => {
		const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {})
		const marks = await readDxf(fixture('japanese.dxf'), font)

		const failed = await readDxf(fixture('japanese.dxf'), font, async () => { throw new Error('404') })

		expect(letters(failed).length).toBe(letters(marks).length)
		expect(warn).toHaveBeenCalled()
		warn.mockRestore()
	})
})

describe('the text of the file', () => {
	test('is read in its own code page', () => {
		expect(readDxfText(fixture('japanese.dxf'))).toContain('日本語')
	})

	test('is UTF-8 where it is valid UTF-8, whatever the code page says', () => {
		const text = '0\nSECTION\n2\nHEADER\n9\n$DWGCODEPAGE\n3\nANSI_1252\n0\nENDSEC\n1\nØ12 Ελλ\n0\nEOF\n'

		expect(readDxfText(new TextEncoder().encode(text).buffer)).toContain('Ø12 Ελλ')
	})
})

describe('a model in space', () => {
	test('is read with its heights, through its blocks', async () => {
		const solids = await read('solids.dxf')

		expect(solids.flat).toBe(false)
		expect(solids.unit).toBe(1000)
		const [x, , z] = extent(solids.primitives.filter(({ type }) => type === 'TRIANGLE'))
		expect(x[0]).toBeCloseTo(0)
		expect(z[0]).toBeLessThanOrEqual(0)
		expect(z[1]).toBeCloseTo(3)
	})

	test('a block turned by its insert is turned', async () => {
		const solids = await read('solids.dxf')
		// 2 × 1 turned by 90° at x = 10: 1 to its left, 2 up
		const turned = solids.primitives.filter(({ type, color }) => type === 'TRIANGLE' && color === 0xffffff)
			.filter(({ vertices }) => vertices.every(([x]) => x > 8))

		expect(turned).toHaveLength(12)
		expect(extent(turned).flat().map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([9, 10, 0, 2, 0, 3])
	})

	test('lines alone are one when they are not flat', async () => {
		expect((await readDxf(dxf([line([0, 0, 0], [10, 0, 0]), line([10, 0, 0], [10, 0, 8])]), font)).flat).toBe(false)
		expect((await readDxf(dxf([line([0, 0, 5], [10, 0, 5]), line([10, 0, 5], [10, 8, 5])]), font)).flat).toBe(true)
	})

	test('a draft with a stray height stays a drawing', async () => {
		const text = [0, 'TEXT', 8, '0', 10, 1, 20, 1, 30, 0, 40, 2, 1, 'A']

		expect((await readDxf(dxf([line([0, 0, 0], [10, 0, 8]), text]), font)).flat).toBe(true)
	})
})

describe('what can\'t be read', () => {
	test('something else is refused', async () => {
		await expect(readDxf(new TextEncoder().encode('not a drawing').buffer, font)).rejects.toThrow()
	})

	test('solids are told apart from an empty file', async () => {
		const solid = [0, '3DSOLID', 8, '0', 1, 'nnkf']

		expect(await readDxf(dxf([solid]), font)).toMatchObject({ primitives: [], solids: true })
		expect(await readDxf(dxf([]), font)).toMatchObject({ primitives: [], solids: false })
	})
})
