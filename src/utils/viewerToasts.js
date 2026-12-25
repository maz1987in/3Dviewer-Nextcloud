/**
 * The light viewer (ViewerComponent) raises its warnings as `push-toast`, which the standalone
 * app shows in its own toasts. The pages that mount it elsewhere, the Nextcloud Viewer in Files
 * and a public link's page, listen to none of it, so they show each as a Nextcloud toast.
 *
 * The toasts load with the first one, and only their part of @nextcloud/dialogs: a warning
 * is a nicety, and a module that cannot be loaded must not keep the viewer from opening.
 */

import { logger } from './logger.js'

/** @type {?Promise<object>} */
let toasts = null

/**
 * Show a toast the viewer raises: its message, or else its title, by its type. It stays for as
 * long as the person's own toast setting says.
 *
 * @param {{type?: string, title?: string, message?: string}} [toast] - What the viewer raised
 * @return {Promise<?{hideToast: () => void}>} The toast once it is shown; nothing if it could not be
 */
export function showViewerToast({ type, title, message } = {}) {
	const text = message || title
	if (!text) {
		return Promise.resolve(null)
	}
	toasts ??= import('@nextcloud/dialogs/toast')
	return toasts.then((dialogs) => {
		const shows = { error: dialogs.showError, info: dialogs.showInfo, success: dialogs.showSuccess, warning: dialogs.showWarning }
		const show = shows[type] ?? shows.info
		// The toast reads its text as HTML and shows what that keeps, so a file name with `<` or
		// `&` in it lost part of itself; escaped, what it keeps is the text as written
		return show(String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
	}).catch((error) => {
		// Tried again with the next toast
		toasts = null
		logger.warn('viewerToasts', 'A toast could not be shown', { text, error: error?.message })
		return null
	})
}

/**
 * The toasts of one file in a viewer that shows several: they say something about that file,
 * so they go when the reader leaves it.
 *
 * @return {{show: (toast: object) => void, clear: () => void}} To show one, and to take all of them down
 */
export function fileToasts() {
	let shown = []
	return {
		show(toast) {
			shown.push(showViewerToast(toast))
		},
		clear() {
			// One still on its way is taken down as it arrives
			shown.forEach((showing) => showing.then((toast) => toast?.hideToast?.()))
			shown = []
		},
	}
}
