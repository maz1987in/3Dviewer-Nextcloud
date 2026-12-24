/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * @param {Iterable<object>} primitives - Points, lines and triangles
 * @return {{middle: number[], size: number}} The middle of what they cover, and its
 *   longest side; neither is a finite number when there are none
 */
export function extentOf(primitives) {
	const low = [Infinity, Infinity, Infinity]
	const high = [-Infinity, -Infinity, -Infinity]
	for (const { vertices } of primitives) {
		for (const vertex of vertices) {
			for (let axis = 0; axis < 3; axis++) {
				const value = vertex[axis] ?? 0
				// Not Math.min and max, which take most of a large drawing's time here
				if (value < low[axis]) {
					low[axis] = value
				}
				if (value > high[axis]) {
					high[axis] = value
				}
			}
		}
	}
	return {
		middle: low.map((value, axis) => (value + high[axis]) / 2),
		size: Math.max(...high.map((value, axis) => value - low[axis])),
	}
}
