/**
 * The sizes typed in Changes' key, kept per pair compared in this browser.
 */
import { changesSizesKey, changesPairName, readChangesSizes, writeChangesSizes, MAX_CHANGES_PAIRS } from '../../../src/utils/changesSizes.js'

/** A storage like localStorage, in memory */
function memory() {
	const items = new Map()
	return {
		getItem: (key) => (items.has(key) ? items.get(key) : null),
		setItem: (key, value) => items.set(key, String(value)),
		removeItem: (key) => items.delete(key),
		items,
	}
}
const kept = (storage) => JSON.parse(storage.getItem('threedviewer:changes-sizes'))

describe('changesSizesKey', () => {
	test('names the pair by the open file and the file or version compared', () => {
		expect(changesSizesKey(42, 'file-7')).toBe('42|file-7')
		expect(changesSizesKey('42', 'version-1700000000')).toBe('42|version-1700000000')
	})

	test('names nothing without a saved file or a pair', () => {
		expect(changesSizesKey(null, 'file-7')).toBeNull()
		expect(changesSizesKey('comparison', 'file-7')).toBeNull()
		expect(changesSizesKey(0, 'file-7')).toBeNull()
		expect(changesSizesKey(42, null)).toBeNull()
	})
})

describe('changesPairName', () => {
	test('another file is named by its id, as a saved fit names it', () => {
		expect(changesPairName({ source: 'file', fileId: 7, versionId: null })).toBe('file-7')
		expect(changesPairName({ source: 'file', fileId: null })).toBeNull()
	})

	test('every earlier version is the same pair: last week\'s check and this week\'s compare other versions', () => {
		expect(changesPairName({ source: 'version', fileId: null, versionId: '1700000000' })).toBe('version')
		expect(changesPairName({ source: 'version', fileId: null, versionId: '1800000000' })).toBe('version')
		expect(changesPairName({ source: 'version', versionId: null })).toBeNull()
	})

	test('no comparison is no pair', () => {
		expect(changesPairName({ source: null, fileId: null, versionId: null })).toBeNull()
	})
})

describe('reading and writing', () => {
	test('a pair\'s sizes come back as written', () => {
		const storage = memory()
		writeChangesSizes('42|file-7', { toleranceMm: 0.2, farMm: 20 }, storage)
		writeChangesSizes('42|file-8', { toleranceMm: null, farMm: 5 }, storage)

		expect(readChangesSizes('42|file-7', storage)).toEqual({ toleranceMm: 0.2, farMm: 20 })
		expect(readChangesSizes('42|file-8', storage)).toEqual({ toleranceMm: null, farMm: 5 })
	})

	test('a pair not kept, no key, or nothing stored reads as none', () => {
		const storage = memory()
		expect(readChangesSizes('42|file-7', storage)).toEqual({ toleranceMm: null, farMm: null })
		writeChangesSizes('42|file-7', { toleranceMm: 1, farMm: null }, storage)
		expect(readChangesSizes('42|file-9', storage)).toEqual({ toleranceMm: null, farMm: null })
		expect(readChangesSizes(null, storage)).toEqual({ toleranceMm: null, farMm: null })
	})

	test('a stored size that is not a positive, finite length is not used', () => {
		const storage = memory()
		storage.setItem('threedviewer:changes-sizes', JSON.stringify([
			['1|file-1', { toleranceMm: '2', farMm: -5 }],
			['1|file-2', { toleranceMm: 0, farMm: [3] }],
			['1|file-3', null],
			['1|file-4', { toleranceMm: 1e400, farMm: 4 }],
		]))
		expect(readChangesSizes('1|file-1', storage)).toEqual({ toleranceMm: null, farMm: null })
		expect(readChangesSizes('1|file-2', storage)).toEqual({ toleranceMm: null, farMm: null })
		expect(readChangesSizes('1|file-3', storage)).toEqual({ toleranceMm: null, farMm: null })
		expect(readChangesSizes('1|file-4', storage)).toEqual({ toleranceMm: null, farMm: 4 })
	})

	test('storage that is unreadable or fails is as if nothing were kept, and never throws', () => {
		const garbled = memory()
		garbled.setItem('threedviewer:changes-sizes', '{not json')
		expect(readChangesSizes('42|file-7', garbled)).toEqual({ toleranceMm: null, farMm: null })
		garbled.setItem('threedviewer:changes-sizes', JSON.stringify({ '42|file-7': { farMm: 2 } }))
		expect(readChangesSizes('42|file-7', garbled)).toEqual({ toleranceMm: null, farMm: null })
		// Written over what could not be read
		writeChangesSizes('42|file-7', { toleranceMm: null, farMm: 3 }, garbled)
		expect(readChangesSizes('42|file-7', garbled)).toEqual({ toleranceMm: null, farMm: 3 })

		const failing = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('full') }, removeItem: () => { throw new Error('blocked') } }
		expect(readChangesSizes('42|file-7', failing)).toEqual({ toleranceMm: null, farMm: null })
		expect(() => writeChangesSizes('42|file-7', { toleranceMm: 1, farMm: 2 }, failing)).not.toThrow()
		expect(() => writeChangesSizes('42|file-7', { toleranceMm: 1, farMm: 2 }, undefined)).not.toThrow()
	})

	test('both sizes back to none forget the pair, and nothing is written for no key', () => {
		const storage = memory()
		writeChangesSizes('42|file-7', { toleranceMm: 1, farMm: 2 }, storage)
		writeChangesSizes('42|file-8', { toleranceMm: 1, farMm: null }, storage)
		writeChangesSizes('42|file-7', { toleranceMm: null, farMm: null }, storage)
		expect(kept(storage).map(([key]) => key)).toEqual(['42|file-8'])

		writeChangesSizes(null, { toleranceMm: 1, farMm: 2 }, storage)
		expect(kept(storage).map(([key]) => key)).toEqual(['42|file-8'])
	})

	test('past the most pairs kept, the one used longest ago is forgotten; writing a pair makes it newest', () => {
		const storage = memory()
		for (let i = 1; i <= MAX_CHANGES_PAIRS; i++) {
			writeChangesSizes(`1|file-${i}`, { toleranceMm: i, farMm: null }, storage)
		}
		// file-1 used again: file-2 is now the oldest
		writeChangesSizes('1|file-1', { toleranceMm: 1, farMm: 9 }, storage)
		writeChangesSizes('1|file-101', { toleranceMm: 101, farMm: null }, storage)

		const keys = kept(storage).map(([key]) => key)
		expect(MAX_CHANGES_PAIRS).toBe(100)
		expect(keys).toHaveLength(100)
		expect(keys).not.toContain('1|file-2')
		expect(keys.slice(-2)).toEqual(['1|file-1', '1|file-101'])
		expect(readChangesSizes('1|file-1', storage)).toEqual({ toleranceMm: 1, farMm: 9 })
	})
})
