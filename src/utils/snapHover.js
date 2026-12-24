/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * When to look for what a click would pick, as the pointer moves over the model. A look goes
 * through every triangle near the pointer's line of sight: quick on most models, and on one of
 * a million triangles longer than a frame may take, so there it waits for the pointer to rest.
 */

/** A look that takes longer than this would be felt at every move */
const QUICK_MS = 8

/** How long the pointer has to rest before a slower one */
const REST_MS = 120

/**
 * @param {object} options - Options
 * @param {HTMLElement} options.canvas - What the pointer moves over
 * @param {function(object): void} options.preview - Looks and marks, given where the pointer
 *   is as a mouse event says it (`clientX`, `clientY`, `target`, `shiftKey`)
 * @param {function(): void} options.clear - Takes the mark away
 * @param {function(): boolean} options.blocked - Whether a click now would measure nothing
 * @param {function(): number} [options.now] - The clock
 * @return {{dispose: function(): void}}
 */
export function createSnapHover({ canvas, preview, clear, blocked, now = () => window.performance.now() }) {
	let at = null
	let cost = 0
	let frame = null
	let timer = null

	const cancel = () => {
		if (frame !== null) { cancelAnimationFrame(frame) }
		clearTimeout(timer)
		frame = timer = null
	}
	const look = () => {
		frame = timer = null
		if (at) {
			const began = now()
			preview(at)
			cost = now() - began
		}
	}
	const schedule = () => {
		if (cost <= QUICK_MS) {
			frame ??= requestAnimationFrame(look)
			return
		}
		// A mark left where the pointer was would say a click picks that
		clear()
		clearTimeout(timer)
		timer = setTimeout(look, REST_MS)
	}
	const leave = () => {
		at = null
		cancel()
		clear()
	}
	const move = (event) => {
		if (event.pointerType === 'touch' || event.buttons || blocked()) {
			leave()
			return
		}
		at = { clientX: event.clientX, clientY: event.clientY, target: canvas, shiftKey: event.shiftKey }
		schedule()
	}
	const shift = (event) => {
		if (at && event.key === 'Shift' && at.shiftKey !== (event.type === 'keydown')) {
			at = { ...at, shiftKey: event.type === 'keydown' }
			schedule()
		}
	}

	// A wheel moves the model under a pointer that rests
	const heard = [
		[canvas, 'pointermove', move],
		[canvas, 'wheel', move],
		[canvas, 'pointerleave', leave],
		[window, 'keydown', shift],
		[window, 'keyup', shift],
	]
	heard.forEach(([target, type, listener]) => target.addEventListener(type, listener, { passive: true }))

	return {
		dispose() {
			heard.forEach(([target, type, listener]) => target.removeEventListener(type, listener))
			leave()
		},
	}
}
