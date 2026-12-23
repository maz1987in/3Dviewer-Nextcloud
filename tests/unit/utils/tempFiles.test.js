/**
 * How long the files uploaded for a slicer are kept.
 */
import { tempFiles, KEEP_MS, REPLACED_MS } from '../../../src/utils/tempFiles.js'

beforeEach(() => { jest.useFakeTimers() })
afterEach(() => { jest.useRealTimers() })

const setup = () => {
	const removed = []
	const files = tempFiles({ remove: (id) => removed.push(id) })
	return { files, removed }
}

test('a file is there for an hour, long enough for a slow slicer, and is then removed', () => {
	const { files, removed } = setup()
	files.add(1)
	jest.advanceTimersByTime(KEEP_MS - 1)
	expect(removed).toEqual([])
	jest.advanceTimersByTime(1)
	expect(removed).toEqual([1])
	expect(KEEP_MS).toBe(60 * 60 * 1000)
})

test('one whose link was copied is left to the server, which removes it after 24 hours', () => {
	const { files, removed } = setup()
	files.add(1)
	files.keep(1)
	files.add(2)
	jest.advanceTimersByTime(KEEP_MS * 3)
	expect(removed).toEqual([2])
})

test('a later send lets the earlier file go, once its slicer has had time to fetch it', () => {
	const { files, removed } = setup()
	files.add(1)
	jest.advanceTimersByTime(1000)
	files.add(2)
	jest.advanceTimersByTime(REPLACED_MS - 1)
	expect(removed).toEqual([])
	jest.advanceTimersByTime(1)
	expect(removed).toEqual([1])
	// A send near the end of an earlier one's hour does not lengthen it
	jest.advanceTimersByTime(KEEP_MS - REPLACED_MS - 1000)
	files.add(3)
	jest.advanceTimersByTime(1000)
	expect(removed).toEqual([1, 2])
})
