/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The light viewer's picture from the keyboard, while it has the focus: an arrow does what a
 * drag that way does, as on the full viewer's controller ring.
 */

import { steersDrawing } from '../drawings/drawingControls.js'

/** What one press turns, in radians, slides, in pixels, and leaves of the distance */
const TURN = Math.PI / 36
const SLIDE = 40
const NEARER = 0.9

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/**
 * Move the camera for a key pressed on the picture.
 *
 * @param {KeyboardEvent} event - The press
 * @param {object} controls - The OrbitControls
 * @param {function(): void} fit - Shows the whole model again
 * @return {boolean} Whether the key was one of the picture's; any other, and any with a
 *   modifier the browser has its own use for, is left to the page
 */
export function steerByKey(event, controls, fit) {
	const { key, shiftKey } = event
	if (event.ctrlKey || event.metaKey || event.altKey) {
		return false
	}
	const arrow = Object.hasOwn(ARROWS, key) ? ARROWS[key] : null
	if (arrow && (shiftKey || steersDrawing(controls))) {
		controls.pan(arrow[0] * SLIDE, arrow[1] * SLIDE)
	} else if (arrow) {
		controls.rotateLeft(arrow[0] * TURN)
		controls.rotateUp(arrow[1] * TURN)
	} else if (key === '+' || key === '=') {
		// The = key is + without Shift, as for the browser's own zoom
		controls.dollyIn(NEARER)
	} else if (key === '-') {
		controls.dollyOut(NEARER)
	} else if (key === 'Home') {
		fit()
	} else {
		return false
	}
	return true
}
