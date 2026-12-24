import { isSkipped, markSkipped, unmarkSkipped, clearSkips } from '../../../src/thumbnails/skipList.js'

const KEY = 'threedviewer:thumbnailSkips'

beforeEach(() => {
	localStorage.clear()
})

describe('skip list', () => {
	test('markSkipped then isSkipped is true for that version only', () => {
		markSkipped(7, 'etag-a')

		expect(isSkipped(7, 'etag-a')).toBe(true)
		expect(isSkipped(7, 'etag-b')).toBe(false)
		expect(isSkipped(8, 'etag-a')).toBe(false)
	})

	test('unmarkSkipped takes one version off the list', () => {
		markSkipped(7, 'e', { temporary: true })
		markSkipped(8, 'e')

		unmarkSkipped(7, 'e')

		expect(isSkipped(7, 'e')).toBe(false)
		expect(isSkipped(8, 'e')).toBe(true)
	})

	test('clearSkips empties the list', () => {
		markSkipped(1, 'a')
		markSkipped(2, 'b')

		clearSkips()

		expect(isSkipped(1, 'a')).toBe(false)
		expect(isSkipped(2, 'b')).toBe(false)
		expect(localStorage.getItem(KEY)).toBeNull()
	})

	test('keeps at most 2000 entries, dropping the oldest', () => {
		const seeded = {}
		for (let i = 0; i < 2000; i++) {
			seeded[`${i}:e`] = 1000 + i
		}
		localStorage.setItem(KEY, JSON.stringify(seeded))

		markSkipped(5000, 'new')

		const stored = JSON.parse(localStorage.getItem(KEY))
		expect(Object.keys(stored)).toHaveLength(2000)
		expect(isSkipped(0, 'e')).toBe(false)
		expect(isSkipped(1, 'e')).toBe(true)
		expect(isSkipped(5000, 'new')).toBe(true)
	})

	describe('a skip for a companion that was not there', () => {
		const MINUTE = 60 * 1000
		const DAY = 24 * 60 * MINUTE

		beforeEach(() => jest.useFakeTimers({ now: 1_000_000_000 }))
		afterEach(() => jest.useRealTimers())

		test('lapses after ten minutes, so an upload that was still running is looked at again', () => {
			markSkipped(7, 'e', { temporary: true })
			jest.advanceTimersByTime(9 * MINUTE)
			expect(isSkipped(7, 'e')).toBe(true)

			jest.advanceTimersByTime(2 * MINUTE)
			expect(isSkipped(7, 'e')).toBe(false)
		})

		test('lasts a day once it was not there the second time either', () => {
			markSkipped(7, 'e', { temporary: true })
			jest.advanceTimersByTime(11 * MINUTE)
			markSkipped(7, 'e', { temporary: true })

			jest.advanceTimersByTime(DAY - MINUTE)
			expect(isSkipped(7, 'e')).toBe(true)
			jest.advanceTimersByTime(2 * MINUTE)
			expect(isSkipped(7, 'e')).toBe(false)
		})

		test('any other skip stays, and so does one an earlier version of the app stored', () => {
			localStorage.setItem(KEY, JSON.stringify({ '1:old': Date.now() }))
			markSkipped(2, 'timeout')

			jest.advanceTimersByTime(400 * DAY)
			expect(isSkipped(1, 'old')).toBe(true)
			expect(isSkipped(2, 'timeout')).toBe(true)
		})

		test('both kinds count as entries, the oldest dropped first', () => {
			const seeded = { '0:e': { at: 1, until: 2, tries: 1 } }
			for (let i = 1; i < 2000; i++) {
				seeded[`${i}:e`] = 1000 + i
			}
			localStorage.setItem(KEY, JSON.stringify(seeded))

			markSkipped(5000, 'new', { temporary: true })

			const stored = JSON.parse(localStorage.getItem(KEY))
			expect(Object.keys(stored)).toHaveLength(2000)
			expect(stored).not.toHaveProperty('0:e')
			expect(stored).toHaveProperty('1:e')
		})
	})

	test('skip list survives a throwing localStorage', () => {
		const original = Object.getOwnPropertyDescriptor(window, 'localStorage')
		const throwing = {
			getItem: () => { throw new Error('denied') },
			setItem: () => { throw new Error('denied') },
			removeItem: () => { throw new Error('denied') },
		}
		Object.defineProperty(window, 'localStorage', { value: throwing, configurable: true })
		try {
			expect(() => markSkipped(1, 'a')).not.toThrow()
			expect(() => unmarkSkipped(1, 'a')).not.toThrow()
			expect(() => clearSkips()).not.toThrow()
			expect(() => isSkipped(1, 'a')).not.toThrow()
			expect(isSkipped(1, 'a')).toBe(false)
		} finally {
			Object.defineProperty(window, 'localStorage', original)
		}
	})

	test('a corrupt stored value reads as an empty list', () => {
		localStorage.setItem(KEY, '{not json')

		expect(isSkipped(1, 'a')).toBe(false)
		markSkipped(1, 'a')
		expect(isSkipped(1, 'a')).toBe(true)
	})
})
