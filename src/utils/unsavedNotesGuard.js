/**
 * Leaving the page must not take what was written in a note with it. Closing the tab ends
 * the page before a text's save debounce does, so what waits is sent there and then; and
 * while something could not be saved at all, the browser asks before it leaves.
 */

import { watch } from 'vue'

/**
 * @param {object} deps - what useSharedNotes offers
 * @param {import('vue').Ref<boolean>} deps.hasUnsaved - whether leaving would lose a note
 * @param {() => void} deps.sendWaiting - sends what waits on its debounce, outliving the page
 * @return {() => void} stops watching: the viewer also closes inside a page that stays
 */
export function guardUnsavedNotes({ hasUnsaved, sendWaiting }) {
	const ask = (event) => {
		event.preventDefault()
		// What browsers from before preventDefault() counted here look at
		event.returnValue = true
	}
	// A phone may end a page it has put away without ever saying so
	const onVisibility = () => {
		if (document.visibilityState === 'hidden') {
			sendWaiting()
		}
	}
	window.addEventListener('pagehide', sendWaiting)
	document.addEventListener('visibilitychange', onVisibility)
	// Only while there is something to lose: a page that listens for it is left out of the
	// back/forward cache
	const stopWatching = watch(hasUnsaved, (unsaved) => {
		if (unsaved) {
			window.addEventListener('beforeunload', ask)
		} else {
			window.removeEventListener('beforeunload', ask)
		}
	}, { immediate: true, flush: 'sync' })

	return () => {
		stopWatching()
		window.removeEventListener('beforeunload', ask)
		window.removeEventListener('pagehide', sendWaiting)
		document.removeEventListener('visibilitychange', onVisibility)
	}
}
