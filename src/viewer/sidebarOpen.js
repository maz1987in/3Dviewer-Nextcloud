/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Opening a model in the viewer over the Files list, from the sidebar's "3D" tab.
 *
 * Nextcloud 36 and later: registering the handler (viewer/handler.js) made the viewer
 * register a Files action for it, the one the Files list's "Open with" runs. Running it
 * opens the server's own viewer with this app's handler and keeps the URL in step, as a
 * click on the file in the list does. The action is read from `@nextcloud/files`' shared
 * scope, as stats/registerSidebarTab.js writes tabs there, so the sidebar imports nothing
 * for it. The `OCA.Viewer` 36 keeps for old callers is not used: it warns on every call,
 * goes in Nextcloud 39, and without the handler would have nothing to open a model with.
 *
 * Nextcloud 31 to 35: the Viewer app's `OCA.Viewer.open({ path })`.
 */

import { serverViewerOpensModels } from './serverViewer.js'

const ACTION_ID = 'viewer-open-with-threedviewer'

/**
 * Call now, within the click, and hand back what it returns, or throws, as a promise.
 *
 * @param {() => unknown} open - Opens the viewer
 * @return {Promise<unknown>}
 */
function run(open) {
	try {
		return Promise.resolve(open())
	} catch (error) {
		return Promise.reject(error)
	}
}

/**
 * @param {object} file - What the sidebar knows of the model
 * @param {object} [file.node] - The file, an INode of `@nextcloud/files` (33 and later)
 * @param {object} [file.folder] - The folder the Files app has open
 * @param {object} [file.view] - The Files app's current view
 * @param {string} file.path - Its path in the user's files, for the Viewer app
 * @return {Promise<unknown>|null} The opening when the viewer takes the model over, or
 *   null when the link to the app's page should be followed. On 36 the promise always
 *   resolves: the action reports a viewer that fails to load itself, as it does for a
 *   click in the list. The Viewer app's `open` can throw, which rejects it.
 */
export function openFromSidebar({ node = null, folder = null, view = null, path }) {
	if (serverViewerOpensModels()) {
		const action = window._nc_files_scope?.v4_0?.fileActions?.get?.(ACTION_ID)
		if (!node || typeof action?.exec !== 'function') {
			return null
		}
		// The sidebar knows the file, not the list it is in. In the Files app the address
		// the action sets makes the list open the same file again with its folder, which
		// the viewer takes as the file it is showing, so the folder's models can be paged
		const context = { nodes: [node], contents: [node], folder, view }
		if (typeof action.enabled === 'function' && !action.enabled(context)) {
			return null
		}
		return run(() => action.exec(context))
	}

	const viewer = window.OCA?.Viewer
	if (typeof viewer?.open === 'function') {
		return run(() => viewer.open({ path }))
	}
	return null
}
