/**
 * Bookmarks keep the parts that were hidden when they were saved, for the file they were
 * saved on. Bookmarks are kept for every file together, so another file's bookmark says
 * nothing about this one's parts.
 */
import * as THREE from 'three'
import { useBookmarks, bookmarkParts } from '../../../src/composables/useBookmarks.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

beforeEach(() => localStorage.clear())

const saved = (fileId, parts) => {
	const bookmarks = useBookmarks()
	const camera = new THREE.PerspectiveCamera()
	bookmarks.init(camera, { target: new THREE.Vector3(), update: jest.fn() })
	bookmarks.addBookmark('View 1', {}, { fileId, parts })
	return bookmarks.bookmarks.value[0]
}

test('a bookmark keeps the parts hidden on its file, and survives a reload', () => {
	const bookmark = saved(42, { count: 3, runs: [0, 2, 1] })
	expect(bookmarkParts(bookmark, 42)).toEqual({ count: 3, runs: [0, 2, 1] })
	const reloaded = useBookmarks()
	reloaded.init(new THREE.PerspectiveCamera(), null)
	expect(bookmarkParts(reloaded.bookmarks.value[0], '42')).toEqual({ count: 3, runs: [0, 2, 1] })
})

test('a bookmark saved with nothing hidden shows every part of its file', () => {
	expect(bookmarkParts(saved(42, null), 42)).toBeNull()
})

test('says nothing of another file\'s parts, or from before bookmarks kept them', () => {
	expect(bookmarkParts(saved(42, { count: 3, runs: [0, 2, 1] }), 7)).toBeUndefined()
	expect(bookmarkParts({ name: 'Old', camera: { x: 0, y: 0, z: 1 } }, 42)).toBeUndefined()
})
