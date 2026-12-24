/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The most a frame moves an animation on, in seconds. A page that was hidden draws nothing
 * for minutes; its animation goes on from where it was instead of jumping.
 */
const LONGEST_STEP = 0.25

/**
 * Times the frames of a render loop.
 *
 * The frame limiter's own delta cannot be used for this: it carries what is left over from
 * one frame into the next, so added up it is more than the time that passed.
 *
 * @return {function(number): number} Given a frame's time in milliseconds, the seconds since
 *   the frame before; 0 for the first
 */
export function createFrameStep() {
	let last = null
	return (time) => {
		const seconds = last === null ? 0 : (time - last) / 1000
		last = time
		return Math.min(Math.max(seconds, 0), LONGEST_STEP)
	}
}
