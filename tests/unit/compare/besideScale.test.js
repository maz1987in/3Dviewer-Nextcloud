import { besideScale } from '../../../src/compare/besideScale.js'

test.each([
	['a glTF in metres of the same part', 60, 0.06, 1000, 1000],
	['a part twice as long in another unit', 60, 120, 25.4, 25.4],
	['a building beside a part', 60, 12, 1000, 1000],
	['a part beside a building', 12, 60, 0.001, 0.001],
	['one unit', 60, 6000, 1, 1],
])('%s is drawn at its true size', (_, open, compared, ratio, scale) => {
	expect(besideScale(open, compared, ratio)).toBe(scale)
})

test.each([
	['larger', 60, 60, 1000],
	['larger, and a little changed', 60, 75, 1000],
	['smaller', 60, 60, 0.001],
])('millimetres in a file of metres, its unit makes a speck of the %s one: drawn by the numbers', (_, open, compared, ratio) => {
	expect(besideScale(open, compared, ratio)).toBe(1)
})

test.each([NaN, Infinity, 0, -1])('a ratio of %s scales nothing', (ratio) => {
	expect(besideScale(60, 60, ratio)).toBe(1)
})

test('a flat file without a size is left at its unit', () => {
	expect(besideScale(0, 0, 1000)).toBe(1000)
})
