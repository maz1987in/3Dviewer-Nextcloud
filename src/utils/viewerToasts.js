/**
 * The light viewer (ViewerComponent) raises its warnings as `push-toast`, which the standalone
 * app shows in its own toasts. The pages that mount it elsewhere, the Nextcloud Viewer in Files
 * and a public link's page, listen to none of it, so they show each as a Nextcloud toast.
 */

/**
 * @param {object} dialogs - @nextcloud/dialogs, loaded with the viewer
 * @return {function({type?: string, title?: string, message?: string, timeout?: number}): void}
 *   Shows a toast the viewer raises, its message or else its title, by its type
 */
export function toastShower(dialogs) {
	const shows = { error: dialogs.showError, info: dialogs.showInfo, success: dialogs.showSuccess, warning: dialogs.showWarning }
	return ({ type, title, message, timeout } = {}) => {
		const text = message || title
		if (!text) {
			return
		}
		const show = shows[type] ?? shows.info
		show(text, timeout ? { timeout } : {})
	}
}
