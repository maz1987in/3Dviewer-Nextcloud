/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Scrolling past a model embedded in another site's page. The orbit controls take the wheel and
 * every swipe, so a visitor whose pointer or finger comes to the frame would be stuck on it.
 * In a frame the wheel zooms with Ctrl or ⌘ held only, as it does on an embedded map, and a
 * swipe up or down is the page's. In full screen there is no page to scroll.
 */

/** @return {boolean} Whether there is a page around this one that the reader may be scrolling */
const pageAround = () => window.self !== window.top && !document.fullscreenElement

/**
 * The least a notch of a mouse wheel moves, in pixels: 100 or 120, less where the screen or the
 * page is enlarged. One step of a pinch on a trackpad, which comes as a wheel too, stays below.
 */
const NOTCH = 30

/**
 * @param {WheelEvent} event - A wheel with ctrlKey set
 * @return {boolean} Whether a mouse wheel was turned with Ctrl held, and no trackpad pinched
 */
const isNotch = (event) => event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || Math.abs(event.deltaY) >= NOTCH

/**
 * Whose a swipe up or down on the picture is; asked again whenever full screen starts or ends.
 *
 * @param {HTMLCanvasElement} canvas - The picture, after its OrbitControls were made: they set this too
 */
export function shareSwipes(canvas) {
	canvas.style.touchAction = pageAround() ? 'pan-y' : 'none'
}

/**
 * Leave the wheel and a swipe up or down to the page around the frame.
 *
 * @param {HTMLCanvasElement} canvas - The picture, after its OrbitControls were made
 * @param {function(): void} onScrolled - Called when the wheel went to the page
 */
export function shareScrolling(canvas, onScrolled) {
	shareSwipes(canvas)

	// While capturing, so before the controls. A pinch on a trackpad comes with ctrlKey set
	canvas.addEventListener('wheel', (event) => {
		if (event.ctrlKey && isNotch(event)) {
			// The controls zoom ten times as far for a wheel with ctrlKey, as for a pinch, unless
			// they saw Ctrl go down. While the page around has the focus only that page sees it,
			// so they are given the same wheel with the other key that zooms
			event.stopImmediatePropagation()
			event.preventDefault()
			const { deltaX, deltaY, deltaMode, clientX, clientY } = event
			canvas.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, deltaMode, clientX, clientY, metaKey: true, cancelable: true }))
		} else if (!event.ctrlKey && !event.metaKey && pageAround()) {
			event.stopImmediatePropagation()
			onScrolled()
		}
	}, { capture: true, passive: false })

	// Two fingers are the model's, also where they move up or down together
	canvas.addEventListener('touchmove', (event) => {
		if (event.touches.length > 1 && event.cancelable) {
			event.preventDefault()
		}
	}, { passive: false })
}
