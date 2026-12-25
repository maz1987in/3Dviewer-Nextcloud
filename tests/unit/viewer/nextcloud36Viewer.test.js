/**
 * Nextcloud 36 has no Viewer app: the server's own viewer (@nextcloud/viewer 2) shows a
 * handler's custom element, and the `OCA.Viewer` it leaves for old callers has no
 * `registerHandler`. These pin both ways in: the handler and its element for 36, and the
 * old registration for 31-35, which must not run where it cannot.
 */

jest.mock('@nextcloud/dialogs/toast', () => ({ showWarning: jest.fn() }), { virtual: true })

jest.mock('../../../src/views/ViewerComponent.vue', () => {
	const { h } = require('vue')
	return {
		__esModule: true,
		default: {
			name: 'ViewerComponentStub',
			props: ['fileid', 'filename', 'basename', 'mime', 'davPath', 'active'],
			emits: ['push-toast'],
			setup(props, { emit }) {
				globalThis.__viewerProps = props
				globalThis.__raise = (toast) => emit('push-toast', toast)
				return () => h('div', { class: 'viewer-component-stub' })
			},
		},
	}
})

const node = {
	fileid: 7,
	path: '/Models/part.stl',
	basename: 'part.stl',
	mime: 'model/stl',
	encodedSource: 'http://cloud.test/remote.php/dav/files/alice/Models/part.stl',
}

afterEach(() => {
	delete globalThis.__viewerProps
	document.body.replaceChildren()
})

describe('the handler Nextcloud 36 opens models with', () => {
	const { threedviewerHandler } = require('../../../src/viewer/handler.js')
	const { SUPPORTED_MIMES } = require('../../../src/viewer/mimes.js')

	test('is named for the app, in the Open with menu too', () => {
		expect(threedviewerHandler.id).toBe('threedviewer')
		expect(threedviewerHandler.displayName).toBe('3D Viewer')
		expect(threedviewerHandler.group).toBe('3d-models')
	})

	test('offers no slideshow: each model is a download and a load of its own', () => {
		expect(threedviewerHandler.canSlideshow).toBe(false)
	})

	test('names a custom element the viewer accepts, starting with the app id', () => {
		const { tagName } = threedviewerHandler
		expect(tagName.startsWith('threedviewer-')).toBe(true)
		expect(tagName).toMatch(/^[a-z][a-z0-9_]*(-[a-z0-9_]+)+$/)
	})

	test('takes every model type the app reads', () => {
		for (const mime of SUPPORTED_MIMES) {
			expect(threedviewerHandler.enabled([{ ...node, mime }])).toBe(true)
		}
	})

	test('takes several models at once', () => {
		expect(threedviewerHandler.enabled([node, { ...node, mime: 'model/gltf-binary' }])).toBe(true)
	})

	test('leaves pictures, and a mix of a model and a picture, to other handlers', () => {
		expect(threedviewerHandler.enabled([{ ...node, mime: 'image/png' }])).toBe(false)
		expect(threedviewerHandler.enabled([node, { ...node, mime: 'image/png' }])).toBe(false)
		expect(threedviewerHandler.enabled([])).toBe(false)
	})

	test('defines its element only when the viewer first needs it', async () => {
		expect(window.customElements.get(threedviewerHandler.tagName)).toBeUndefined()
		await threedviewerHandler.onInit()
		expect(window.customElements.get(threedviewerHandler.tagName)).toBeDefined()
		// A second call, from another copy of the script, does not throw
		await threedviewerHandler.onInit()
	})
})

describe('the element the viewer shows a model in', () => {
	const { defineViewerElement } = require('../../../src/viewer/element.js')
	const tagName = 'threedviewer-test-element'
	defineViewerElement(tagName)

	/**
	 * @return {Promise<{el: HTMLElement, loaded: jest.Mock, errored: jest.Mock}>} An element
	 *   given a node, as the viewer gives it one
	 */
	async function show() {
		const el = document.createElement(tagName)
		const loaded = jest.fn()
		const errored = jest.fn()
		el.addEventListener('loaded', loaded)
		el.addEventListener('errored', errored)
		el.file = node
		document.body.appendChild(el)
		for (let i = 0; i < 10 && loaded.mock.calls.length === 0; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		return { el, loaded, errored }
	}

	test('gives the viewer component what the Viewer app used to', async () => {
		await show()
		expect(globalThis.__viewerProps).toMatchObject({
			fileid: 7,
			filename: '/Models/part.stl',
			basename: 'part.stl',
			mime: 'model/stl',
			davPath: 'http://cloud.test/remote.php/dav/files/alice/Models/part.stl',
			active: true,
		})
	})

	test('says it is loaded once its view is up, so its own progress shows', async () => {
		const { el, loaded, errored } = await show()
		expect(loaded).toHaveBeenCalledTimes(1)
		expect(errored).not.toHaveBeenCalled()
		expect(el.querySelector('.viewer-component-stub')).not.toBeNull()
	})

	test('fills the room the viewer gives it, and what it leaves empty below', async () => {
		const el = document.createElement(tagName)
		el.file = node
		el.maxWidth = 1200
		el.maxHeight = 640
		document.body.appendChild(el)
		for (let i = 0; i < 10 && !el.querySelector('.threedviewer-viewer-element'); i++) {
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		const box = el.querySelector('.threedviewer-viewer-element')
		expect(box.style.width).toBe('1200px')
		expect(box.style.height).toBe('calc(640px + var(--header-height, 0px))')
		expect(box.style.position).toBe('absolute')

		el.maxHeight = 500
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(box.style.height).toBe('calc(500px + var(--header-height, 0px))')

		// Inline in a page there is no title bar, and what follows comes right below
		el.embedded = true
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(box.style.height).toBe('500px')
		expect(box.style.position).toBe('')
	})

	test('keeps a swipe on the model for turning it, not for the next file', async () => {
		const el = document.createElement(tagName)
		const canSwipe = jest.fn()
		el.addEventListener('update:canSwipe', canSwipe)
		el.file = node
		document.body.appendChild(el)
		for (let i = 0; i < 10 && canSwipe.mock.calls.length === 0; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		expect(canSwipe).toHaveBeenCalled()
		expect(canSwipe.mock.calls.every(([event]) => event.detail[0] === false)).toBe(true)
	})

	test('says so again once shown, when the viewer surely listens: it starts listening after the element mounts', async () => {
		const el = document.createElement(tagName)
		el.file = node
		document.body.appendChild(el)
		await new Promise((resolve) => setTimeout(resolve, 0))
		const canSwipe = jest.fn()
		el.addEventListener('update:canSwipe', canSwipe)
		el.shown = true
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(canSwipe).toHaveBeenCalledTimes(1)
		expect(canSwipe.mock.calls[0][0].detail).toEqual([false])
	})

	test.each([
		['the next file is shown', (el) => { el.shown = false }],
		['another file takes its place', (el) => { el.file = { ...node, fileid: 8 } }],
		['the viewer closes', (el) => { el.remove() }],
	])('takes its warning down once %s', async (when, leave) => {
		const { showWarning } = require('@nextcloud/dialogs/toast')
		const toast = { hideToast: jest.fn() }
		showWarning.mockReturnValueOnce(toast)
		const { el } = await show()
		el.shown = true
		globalThis.__raise({ type: 'warning', message: '3 textures could not be loaded' })
		const settled = async () => {
			for (let i = 0; i < 5; i++) {
				await new Promise((resolve) => setTimeout(resolve, 0))
			}
		}
		await settled()
		expect(showWarning).toHaveBeenCalledWith('3 textures could not be loaded')
		expect(toast.hideToast).not.toHaveBeenCalled()

		leave(el)
		await settled()
		expect(toast.hideToast).toHaveBeenCalledTimes(1)
	})

	test('gives the view the translation functions it reads from the page', () => {
		expect(typeof window.t).toBe('function')
		expect(typeof window.n).toBe('function')
	})

	test('lives in the page, where Nextcloud\'s styles reach it', async () => {
		const { el } = await show()
		expect(el.shadowRoot).toBeNull()
	})
})

describe('an element whose view cannot be loaded', () => {
	test('tells the viewer, which shows its own message', async () => {
		const { defineViewerElement } = require('../../../src/viewer/element.js')
		const error = jest.spyOn(console, 'error').mockImplementation(() => {})
		defineViewerElement('threedviewer-broken-element', () => Promise.reject(new Error('chunk failed')))
		const el = document.createElement('threedviewer-broken-element')
		const errored = jest.fn()
		const loaded = jest.fn()
		el.addEventListener('errored', errored)
		el.addEventListener('loaded', loaded)
		el.file = node
		document.body.appendChild(el)
		for (let i = 0; i < 10 && errored.mock.calls.length === 0; i++) {
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		expect(errored).toHaveBeenCalledTimes(1)
		expect(errored.mock.calls[0][0].detail[0].message).toBe('chunk failed')
		expect(loaded).not.toHaveBeenCalled()
		error.mockRestore()
	})
})

describe('the Viewer app registration of Nextcloud 31-35', () => {
	const { registerWithViewerApp } = require('../../../src/viewer/viewerApp.js')
	const { SUPPORTED_MIMES } = require('../../../src/viewer/mimes.js')

	test('registers the handler with the Viewer app', () => {
		const viewer = { registerHandler: jest.fn(), handlers: {} }
		expect(registerWithViewerApp(viewer)).toBe(true)
		expect(viewer.registerHandler).toHaveBeenCalledWith(expect.objectContaining({
			id: 'threedviewer',
			group: '3d-models',
			mimes: SUPPORTED_MIMES,
			component: expect.any(Function),
		}))
	})

	test('does nothing on Nextcloud 36, whose OCA.Viewer cannot register handlers', () => {
		const error = jest.spyOn(console, 'error').mockImplementation(() => {})
		const viewer = { open: jest.fn(), mimetypes: [] }
		expect(registerWithViewerApp(viewer)).toBe(false)
		expect(error).not.toHaveBeenCalled()
		error.mockRestore()
	})

	test('does nothing without a Viewer at all', () => {
		expect(registerWithViewerApp(undefined)).toBe(false)
	})

	test('does not register twice', () => {
		const viewer = { registerHandler: jest.fn(), handlers: { threedviewer: {} } }
		expect(registerWithViewerApp(viewer)).toBe(false)
		expect(viewer.registerHandler).not.toHaveBeenCalled()
	})
})

describe('a single-file public share', () => {
	const { serverViewerOpensModels } = require('../../../src/viewer/serverViewer.js')

	afterEach(() => { delete window._nc_viewer_scope })

	test('is left to Nextcloud 36\'s viewer, which opens the file itself, once the handler is in it', () => {
		window._nc_viewer_scope = { handlers_v2: { handlers: new Map([['images', {}], ['threedviewer', {}]]) } }
		expect(serverViewerOpensModels()).toBe(true)
	})

	test('is shown in place where the server\'s viewer has no handler for models', () => {
		window._nc_viewer_scope = { handlers_v2: { handlers: new Map([['images', {}]]) } }
		expect(serverViewerOpensModels()).toBe(false)
	})

	test('is shown in place on Nextcloud 31-35, which have no such viewer', () => {
		expect(serverViewerOpensModels()).toBe(false)
	})
})
