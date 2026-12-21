/**
 * The Viewer app's handler, for Nextcloud 31-35.
 *
 * Nextcloud 36 has no Viewer app. The `OCA.Viewer` it leaves on the page for old callers
 * opens files but cannot register a handler, so nothing is registered there: the
 * threedviewer-viewer-init script registers with the server's viewer instead.
 */

import { SUPPORTED_MIMES } from './mimes.js'

const HANDLER_ID = 'threedviewer'

// The script can load more than once on a page (Files, then the app's own entry)
const REGISTERED = '__threedviewer_viewer_handler_registered'

/**
 * @param {object} [viewer] - The page's `OCA.Viewer`
 * @return {boolean} Whether the handler was registered now
 */
export function registerWithViewerApp(viewer) {
	if (typeof viewer?.registerHandler !== 'function'
		|| window[REGISTERED] === true
		|| viewer.handlers?.[HANDLER_ID]) {
		return false
	}
	window[REGISTERED] = true

	try {
		viewer.registerHandler({
			id: HANDLER_ID,
			group: '3d-models',
			mimes: SUPPORTED_MIMES,
			component: () => import(/* webpackChunkName: "threedviewer-viewer" */ '../views/ViewerWrapper.js'),
			canCompare: false,
		})
		return true
	} catch (error) {
		if (/already registered|duplicate|same name/.test(error?.message ?? '')) {
			return false
		}
		console.error('[ThreeDViewer] Failed to register viewer handler:', error)
		delete window[REGISTERED]
		return false
	}
}
