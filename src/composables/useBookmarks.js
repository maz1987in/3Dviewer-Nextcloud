/**
 * View state bookmarks composable
 * Save and restore camera position + display toggles
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ref } from 'vue'
import { logger } from '../utils/logger.js'

const STORAGE_KEY = '3dviewer-bookmarks'

/**
 * What a bookmark says of the parts of the file open now. Bookmarks are kept for every file
 * together, so only one saved on this file says anything.
 *
 * @param {object} bookmark - A saved bookmark
 * @param {number|string} fileId - The file open now
 * @return {{count: number, runs: number[]}|null|undefined} The parts it shows
 *   (utils/partsInView.js); null for every part; undefined when it says nothing of them
 */
export function bookmarkParts(bookmark, fileId) {
	if (!bookmark || bookmark.fileId === undefined || fileId === null || fileId === undefined || String(bookmark.fileId) !== String(fileId)) {
		return undefined
	}
	return bookmark.parts ?? null
}

export function useBookmarks() {
	const bookmarks = ref([])
	let activeCamera = () => null
	let toggleProjection = null
	const controlsRef = ref(null)

	/**
	 * Initialise with the viewer's camera and controls
	 *
	 * @param {function(): THREE.Camera} camera - The camera in use: each projection has its own
	 * @param {OrbitControls} controls - Its controls
	 * @param {function(): void} [toggle] - Switches the viewer to the other projection
	 */
	const init = (camera, controls, toggle = null) => {
		activeCamera = camera
		toggleProjection = toggle
		controlsRef.value = controls
		loadFromStorage()
		logger.info('useBookmarks', 'Initialized', { count: bookmarks.value.length })
	}

	/**
	 * Save the current view as a bookmark.
	 *
	 * @param {?string} name - What to call it; null for its number
	 * @param {object} [displayState] - The app's display toggles: grid, axes, wireframe, backgroundColor
	 * @param {object} [model] - The file open, and which of its parts are drawn
	 * @param {number|string} [model.fileId] - The file
	 * @param {?{count: number, runs: number[]}} [model.parts] - null while nothing is hidden
	 */
	const addBookmark = (name, displayState = {}, { fileId = null, parts = null } = {}) => {
		const cam = activeCamera()
		const ctrl = controlsRef.value
		if (!cam) {
			logger.warn('useBookmarks', 'Cannot save: no camera')
			return
		}

		const bookmark = {
			name: name || t('threedviewer', 'View {number}', { number: bookmarks.value.length + 1 }),
			camera: {
				x: cam.position.x,
				y: cam.position.y,
				z: cam.position.z,
			},
			target: ctrl
				? {
					x: ctrl.target.x,
					y: ctrl.target.y,
					z: ctrl.target.z,
				}
				: { x: 0, y: 0, z: 0 },
			zoom: cam.zoom,
			projection: cam.isOrthographicCamera ? 'orthographic' : 'perspective',
			display: { ...displayState },
			createdAt: Date.now(),
		}
		if (fileId !== null && fileId !== undefined) {
			bookmark.fileId = String(fileId)
			bookmark.parts = parts
		}

		bookmarks.value.push(bookmark)
		saveToStorage()
		logger.info('useBookmarks', 'Bookmark saved', { name: bookmark.name })
	}

	/**
	 * Restore a bookmarked view
	 * @param {number} index
	 * @return {object|null} The display state to apply, or null
	 */
	const loadBookmark = (index) => {
		const bookmark = bookmarks.value[index]
		if (!bookmark) return null

		// Projection first: switching it afterwards would recompute the zoom. A bookmark from before
		// these were kept opens as the viewer is
		if (bookmark.projection && (bookmark.projection === 'orthographic') !== Boolean(activeCamera()?.isOrthographicCamera)) {
			toggleProjection?.()
		}
		const cam = activeCamera()
		const ctrl = controlsRef.value
		if (!cam) return null

		if (bookmark.zoom > 0) {
			cam.zoom = bookmark.zoom
			cam.updateProjectionMatrix()
		}
		cam.position.set(bookmark.camera.x, bookmark.camera.y, bookmark.camera.z)
		if (ctrl && bookmark.target) {
			ctrl.target.set(bookmark.target.x, bookmark.target.y, bookmark.target.z)
			ctrl.update()
			// The fit drew from and to what suits its own distance: seen from inside a building,
			// the walls close by would be missing
			const distance = cam.position.distanceTo(ctrl.target)
			if (distance > 0 && !cam.isOrthographicCamera) {
				cam.near = Math.min(cam.near, distance / 100)
				cam.far = Math.max(cam.far, distance * 100)
				cam.updateProjectionMatrix()
			}
		}

		logger.info('useBookmarks', 'Bookmark loaded', { name: bookmark.name })
		return bookmark.display || null
	}

	/**
	 * Remove a bookmark by index
	 * @param {number} index
	 */
	const removeBookmark = (index) => {
		if (index >= 0 && index < bookmarks.value.length) {
			const removed = bookmarks.value.splice(index, 1)
			saveToStorage()
			logger.info('useBookmarks', 'Bookmark removed', { name: removed[0]?.name })
		}
	}

	/**
	 * Persist bookmarks to localStorage
	 */
	const saveToStorage = () => {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(bookmarks.value))
		} catch {
			// Silently ignore storage errors
		}
	}

	/**
	 * Load bookmarks from localStorage
	 */
	const loadFromStorage = () => {
		try {
			const stored = localStorage.getItem(STORAGE_KEY)
			if (stored) {
				bookmarks.value = JSON.parse(stored)
			}
		} catch {
			bookmarks.value = []
		}
	}

	const dispose = () => {
		activeCamera = () => null
		toggleProjection = null
		controlsRef.value = null
		logger.info('useBookmarks', 'Disposed')
	}

	return {
		bookmarks,
		init,
		addBookmark,
		loadBookmark,
		removeBookmark,
		dispose,
	}
}
