/**
 * Register 3D model viewer handler with Nextcloud Viewer app
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate, translatePlural } from '@nextcloud/l10n'

// Import Nextcloud dialogs styles
import { getPublicShareContext } from './composables/usePublicShare.js'
import { mountPublicViewer } from './utils/publicViewer.js'
import { serverViewerOpensModels } from './viewer/serverViewer.js'
import { registerWithViewerApp } from './viewer/viewerApp.js'

// Design tokens and primitives for the viewer chrome. Themed values resolve to
// Nextcloud variables, so a themed instance follows its own palette.
import './css/design-system.css'

// Forced-colors (Windows High Contrast) accessibility overrides — scoped
// entirely to @media (forced-colors: active), no effect on default rendering.
import './css/forced-colors.css'

// Make translation functions globally available for all components
if (typeof window !== 'undefined') {
	window.t = translate
	window.n = translatePlural
}

// Test hook for tests/playwright/thumbnail-worker.spec.ts, like the window.__LOAD_COMPLETE
// flag the viewer sets. Only a test harness sets __THREEDVIEWER_TEST__, so production never
// loads this chunk from here. The whole module is exposed (renderInWorker,
// canRenderInBackground and the rest): naming the two again costs the entry chunk bytes.
if (window.__THREEDVIEWER_TEST__ === true) {
	import('./thumbnails/workerRenderer.js').then((thumbnails) => {
		window.__threedviewerThumbnails = thumbnails
	})
}

// Mode 1: The Viewer app's handler, on Nextcloud 31-35. Nextcloud 36 has no Viewer app: its
// handler is registered by the threedviewer-viewer-init script instead.
registerWithViewerApp(globalThis?.OCA?.Viewer)

// Mode 1b: Public share of a single 3D file.
// On Nextcloud 31-35 there is no file list to click and no #threedviewer container —
// files_sharing owns this template — so render the viewer in place of the default download
// page. Nextcloud 36 opens the file in its own viewer, with the handler of
// threedviewer-viewer-init, so nothing is mounted here. Folder shares need nothing extra:
// the handler already fires when a model is opened from the listing.
const publicShare = getPublicShareContext()
if (publicShare?.isSingleFile && publicShare.fileId && !serverViewerOpensModels()) {
	const content = document.getElementById('content')
	if (content) {
		mountPublicViewer(content, publicShare)
	}
}

// Background thumbnails for the folders browsed in Files; the module checks the user
// and their settings. A public share page has no user to store thumbnails for.
if (!publicShare && location.pathname.includes('/apps/files')) {
	import('./thumbnails/filesPage.js').then(m => m.startFilesThumbnails())
}

// Mode 2: Mount advanced viewer app when #threedviewer div exists (standalone page)
const appRoot = document.getElementById('threedviewer')
if (appRoot) {
	const fileId = appRoot.dataset.fileId
	const filename = appRoot.dataset.filename
	const dir = appRoot.dataset.dir

	// Dynamically import Vue and App component
	Promise.all([
		import('vue'),
		import('./App.vue'),
	]).then(([{ createApp, h }, { default: App }]) => {
		const app = createApp({
			render: () => h(App, {
				fileId: fileId || null,
				filename: filename || null,
				dir: dir || null,
			}),
		})

		// Add global translation functions
		app.config.globalProperties.t = translate
		app.config.globalProperties.n = translatePlural

		const instance = app.mount('#threedviewer')
		// Expose app instance for debugging and to avoid unused variable lint error
		window.__THREEDVIEWER_APP = instance
	}).catch(err => {
		console.error('Failed to mount advanced viewer:', err)
	})
}
