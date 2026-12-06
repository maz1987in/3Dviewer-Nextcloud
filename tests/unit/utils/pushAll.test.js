/**
 * Adding a list of any length to another: a spread push passes each item as an argument,
 * and past about 120,000 arguments V8 throws.
 */
import { pushAll } from '../../../src/utils/arrayHelpers.js'
import { max, min } from '../../../src/utils/mathHelpers.js'

const many = Array.from({ length: 200000 }, (_, i) => i)

describe('pushAll', () => {
	it('adds every item, in order, however many there are', () => {
		const target = [-1]
		expect(pushAll(target, many)).toBe(target)
		expect(target).toHaveLength(200001)
		expect(target[200000]).toBe(199999)
	})

	it('takes any iterable', () => {
		expect(pushAll([], new Set([1, 2]))).toEqual([1, 2])
		expect(pushAll([], Object.values({ a: 'x' }))).toEqual(['x'])
	})
})

describe('min and max', () => {
	it('find the least and the greatest of a list of any length', () => {
		expect(min(many)).toBe(0)
		expect(max(many)).toBe(199999)
		expect(max(many.map((v) => ({ v })), 'v')).toBe(199999)
		expect(min(many.map((v) => ({ v: v + 1 })), 'v')).toBe(1)
	})

	it('keep what they gave for an empty list and for NaN', () => {
		expect(min([])).toBe(Infinity)
		expect(max([])).toBe(-Infinity)
		expect(max([1, NaN])).toBeNaN()
	})

	it('pass over a hole in a list of objects', () => {
		// eslint-disable-next-line no-sparse-arrays
		const holed = [{ v: 1 }, , { v: 3 }]
		expect(min(holed, 'v')).toBe(1)
		expect(max(holed, 'v')).toBe(3)
	})
})
