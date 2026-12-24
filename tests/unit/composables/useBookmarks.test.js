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
	bookmarks.init(() => camera, { target: new THREE.Vector3(), update: jest.fn() })
	bookmarks.addBookmark('View 1', {}, { fileId, parts })
	return bookmarks.bookmarks.value[0]
}

test('a bookmark keeps the parts hidden on its file, and survives a reload', () => {
	const bookmark = saved(42, { count: 3, runs: [0, 2, 1] })
	expect(bookmarkParts(bookmark, 42)).toEqual({ count: 3, runs: [0, 2, 1] })
	const reloaded = useBookmarks()
	reloaded.init(() => new THREE.PerspectiveCamera(), null)
	expect(bookmarkParts(reloaded.bookmarks.value[0], '42')).toEqual({ count: 3, runs: [0, 2, 1] })
})

test('a bookmark saved with nothing hidden shows every part of its file', () => {
	expect(bookmarkParts(saved(42, null), 42)).toBeNull()
})

test('says nothing of another file\'s parts, or from before bookmarks kept them', () => {
	expect(bookmarkParts(saved(42, { count: 3, runs: [0, 2, 1] }), 7)).toBeUndefined()
	expect(bookmarkParts({ name: 'Old', camera: { x: 0, y: 0, z: 1 } }, 42)).toBeUndefined()
})

describe('the camera in use, not the one the viewer started with', () => {
	const viewer = () => {
		const cameras = { perspective: new THREE.PerspectiveCamera(), orthographic: new THREE.OrthographicCamera() }
		const state = { type: 'perspective' }
		const bookmarks = useBookmarks()
		const toggle = jest.fn(() => { state.type = state.type === 'perspective' ? 'orthographic' : 'perspective' })
		bookmarks.init(() => cameras[state.type], { target: new THREE.Vector3(), update: jest.fn() }, toggle)
		return { bookmarks, cameras, state, toggle }
	}

	test('a view saved in orthographic opens as it was: its angle, its zoom and its projection', () => {
		const { bookmarks, cameras, state } = viewer()
		cameras.perspective.position.set(6, 11, 12)
		state.type = 'orthographic'
		cameras.orthographic.position.set(-2, 11, 14)
		cameras.orthographic.zoom = 2.5
		bookmarks.addBookmark('View 1')
		expect(bookmarks.bookmarks.value[0]).toMatchObject({ camera: { x: -2, y: 11, z: 14 }, zoom: 2.5, projection: 'orthographic' })

		cameras.orthographic.zoom = 1
		state.type = 'perspective'
		bookmarks.loadBookmark(0)

		expect(state.type).toBe('orthographic')
		expect(cameras.orthographic.position.toArray()).toEqual([-2, 11, 14])
		expect(cameras.orthographic.zoom).toBe(2.5)
		expect(cameras.orthographic.projectionMatrix.elements[5]).toBeCloseTo(2.5, 6)
	})

	test('a bookmark from before these were kept opens in the projection in use', () => {
		const { bookmarks, cameras, state, toggle } = viewer()
		state.type = 'orthographic'
		cameras.orthographic.zoom = 3
		bookmarks.bookmarks.value.push({ name: 'Old', camera: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 }, display: {} })
		bookmarks.loadBookmark(0)
		expect(toggle).not.toHaveBeenCalled()
		expect(cameras.orthographic.position.toArray()).toEqual([1, 2, 3])
		expect(cameras.orthographic.zoom).toBe(3)
	})
})

describe('how near and how far is drawn', () => {
	const load = (camera, target) => {
		const bookmarks = useBookmarks()
		bookmarks.init(() => camera, { target: new THREE.Vector3(), update: jest.fn() })
		bookmarks.bookmarks.value = [{ name: 'Room', camera: { x: 0, y: 2, z: 0 }, target, display: {} }]
		bookmarks.loadBookmark(0)
	}

	test('a view saved inside a building draws the walls beside it, after the whole was shown', () => {
		// Fitted from 150 m away; the point looked at is 5 m ahead
		const camera = new THREE.PerspectiveCamera(75, 1, 1.5, 15000)
		load(camera, { x: 0, y: 2, z: -5 })
		expect(camera.near).toBeCloseTo(0.05)
		expect(camera.far).toBe(15000)
		expect(camera.projectionMatrix.elements[14]).toBeCloseTo(-2 * camera.far * camera.near / (camera.far - camera.near), 6)
	})

	test('a view from far off is drawn whole after one close up', () => {
		const camera = new THREE.PerspectiveCamera(75, 1, 0.01, 100)
		load(camera, { x: 0, y: 2, z: -150 })
		expect(camera.near).toBe(0.01)
		expect(camera.far).toBe(15000)
	})

	test('an orthographic view keeps its range, and a bookmark on its target is left alone', () => {
		const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 1.5, 15000)
		load(flat, { x: 0, y: 2, z: -5 })
		expect([flat.near, flat.far]).toEqual([1.5, 15000])
		const camera = new THREE.PerspectiveCamera(75, 1, 1.5, 15000)
		load(camera, { x: 0, y: 2, z: 0 })
		expect(camera.near).toBe(1.5)
	})
})
