/**
 * The element Nextcloud 36's viewer shows a model in.
 *
 * The server's viewer (@nextcloud/viewer 2) renders a handler as a custom element and
 * hands it the file as a `@nextcloud/files` node. This one renders the same
 * ViewerComponent the Viewer app showed, with the props that app used to pass.
 *
 * The viewer keeps an element hidden until it says `loaded`. It says so as soon as its view
 * is up, not when the model is in: the view has its own progress, with a percentage and a
 * Cancel, and its own message when a model cannot be opened, which say more than the
 * viewer's spinner and one-line error. `errored` is only for a view that cannot be loaded.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate, translatePlural } from '@nextcloud/l10n'
import { defineCustomElement, h, markRaw, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { fileToasts } from '../utils/viewerToasts.js'

/**
 * @param {object} node - The file, as a `@nextcloud/files` node
 * @return {object} The props the Viewer app gave ViewerComponent for it
 */
export function propsFromNode(node) {
	return {
		fileid: node.fileid,
		filename: node.path,
		basename: node.basename,
		mime: node.mime,
		davPath: node.encodedSource,
	}
}

/**
 * The room the viewer gives a file, which follows the window and the sidebar. In its window
 * it leaves as much below the file as its title bar takes above it, and the model has that
 * too; inline in a page (`embedded`) there is neither.
 *
 * @param {{maxWidth: number, maxHeight: number, embedded: boolean}} props - The element's
 * @return {object} The style of the box the view is in
 */
function boxStyle({ maxWidth, maxHeight, embedded }) {
	const width = maxWidth > 0 ? `${maxWidth}px` : '100%'
	if (embedded || maxHeight <= 0) {
		return { width, height: maxHeight > 0 ? `${maxHeight}px` : '100vh' }
	}
	return { position: 'absolute', top: '0', insetInlineStart: '0', width, height: `calc(${maxHeight}px + var(--header-height, 0px))` }
}

/**
 * @param {() => Promise<object>} loadView - Imports the view's module
 * @return {object} The element's component
 */
function viewerElement(loadView) {
	return {
	name: 'ThreeDViewerElement',
	props: {
		file: { type: Object, default: null },
		files: { type: Array, default: () => [] },
		maxWidth: { type: Number, default: 0 },
		maxHeight: { type: Number, default: 0 },
		shown: { type: Boolean, default: false },
		embedded: { type: Boolean, default: false },
		isSidebarShown: { type: Boolean, default: false },
	},
	emits: ['loaded', 'errored', 'update:canSwipe'],
	setup(props, { emit }) {
		const view = shallowRef(null)
		const toasts = fileToasts()

		// A drag across the model turns it: the viewer would take it for a swipe to the next
		// file, as it would for a picture. The viewer listens from a tick after the element
		// mounts, so this is said with `loaded` and again each time the file is shown.
		const keepSwipes = () => emit('update:canSwipe', false)
		watch(() => props.shown, (shown) => shown ? keepSwipes() : toasts.clear())
		watch(() => props.file?.fileid, toasts.clear)
		onBeforeUnmount(toasts.clear)

		onMounted(async () => {
			try {
				view.value = markRaw((await loadView()).default)
			} catch (error) {
				console.error('[ThreeDViewer] Could not load the viewer:', error)
				emit('errored', error instanceof Error ? error : new Error(String(error)))
				return
			}
			await nextTick()
			keepSwipes()
			emit('loaded')
		})

		return () => (view.value && props.file
			? h('div', {
				class: 'threedviewer-viewer-element',
				style: boxStyle(props),
			}, [
				h(view.value, {
					...propsFromNode(props.file),
					active: true,
					// The viewer listens to none of the view's warnings, so they are shown here
					'onPush-toast': toasts.show,
				}),
			])
			: null)
	},
	}
}

/** @return {Promise<object>} The view's module, in a chunk of its own */
const importView = () => import(/* webpackChunkName: "threedviewer-viewer" */ '../views/ViewerComponent.vue')

/**
 * Define the element under the name, once per page.
 *
 * @param {string} tagName - The custom element's name
 * @param {() => Promise<object>} [loadView] - Imports the view's module
 */
export function defineViewerElement(tagName, loadView = importView) {
	if (window.customElements.get(tagName)) {
		return
	}
	// The view reads them from the page in places, which main.js sets where it runs; a page
	// that opens a model in the server's viewer may not run it
	window.t ??= translate
	window.n ??= translatePlural
	window.customElements.define(tagName, defineCustomElement(viewerElement(loadView), {
		// In the page, where Nextcloud's variables and the viewer's own styles reach it
		shadowRoot: false,
		configureApp(app) {
			app.config.globalProperties.t = translate
			app.config.globalProperties.n = translatePlural
		},
	}))
}
