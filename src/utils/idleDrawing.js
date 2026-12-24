/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * How often a viewer's loop draws. A model left on the screen is drawn a few times a second
 * instead of at full rate, so it does not keep the graphics card, a fan or a phone's battery
 * busy for the same picture.
 *
 * It slows down rather than stopping: many tools and late arrivals (a texture, an overlay, a
 * note) change the scene without telling the loop, and those show within a quarter of a
 * second. What must be smooth is found here instead: anyone doing something on the page, and
 * the camera moving, for whatever reason. A viewer adds what else moves (`busy`).
 */

/** How long a picture stands still before it is drawn less often, in milliseconds. */
const IDLE_AFTER_MS = 2000

/** How often it is drawn then. */
const IDLE_INTERVAL_MS = 250

/**
 * How much a camera standing still may differ from one frame to the next, relative to its
 * size: the orbit controls work its place out anew each time, and rounding moves it a little.
 */
const STILL = 1e-6

/** Anything a person does: heard on its way down, as some controls stop their events. */
const ACTIVITY = ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'touchstart', 'touchmove', 'keydown', 'keyup', 'click', 'input', 'change', 'resize', 'focus']

/**
 * @param {object} [options] - Options
 * @param {EventTarget} [options.target] - Where to listen for activity
 * @param {function(): number} [options.now] - The clock the frames' times are of
 * @return {{skips: function(number, boolean): boolean, drew: function(number, import('three').Camera): void, wake: function(): void, dispose: function(): void, idle: boolean}}
 *   `skips` says whether to leave a frame out, given its time and whether the viewer has
 *   something moving; `drew` is told of each frame drawn, and `wake` of a change it can't see
 */
export function createIdleDrawing({ target = window, now = () => window.performance.now() } = {}) {
	let activeAt = now()
	let drawnAt = -Infinity
	let idle = false
	// Where the camera was at the last frame drawn: its place and its projection
	const seen = new Float64Array(32)

	const wake = () => {
		activeAt = now()
		idle = false
	}
	const listening = { capture: true, passive: true }
	ACTIVITY.forEach((type) => target.addEventListener(type, wake, listening))

	return {
		get idle() {
			return idle
		},
		wake,
		skips(time, busy) {
			if (busy) {
				wake()
			}
			idle = time - activeAt > IDLE_AFTER_MS
			return idle && time - drawnAt < IDLE_INTERVAL_MS
		},
		drew(time, camera) {
			drawnAt = time
			const shown = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements]
			if (shown.some((value, i) => Math.abs(value - seen[i]) > STILL * Math.max(1, Math.abs(value)))) {
				seen.set(shown)
				wake()
			}
		},
		dispose() {
			ACTIVITY.forEach((type) => target.removeEventListener(type, wake, listening))
		},
	}
}
