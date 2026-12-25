/**
 * Where a small box that floats over the viewer, such as a message, covers nothing.
 */

/** Pixels left between the box and what it steps aside for. */
const GAP = 12

/**
 * @typedef {{left: number, top: number, right: number, bottom: number}} Box
 */

/**
 * @param {Box} a - A box
 * @param {Box} b - Another
 * @return {number} The area they share, 0 when they are apart
 */
const shared = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
	* Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

/**
 * @param {Box} box - The box
 * @param {Box[]} taken - What stands on the page
 * @return {number} How much of these the box covers
 */
export const coveredBy = (box, taken) => taken.reduce((sum, other) => sum + shared(box, other), 0)

/**
 * How far to move a box to the nearest place where it covers nothing. In a window with no
 * such place it goes where it covers the least.
 *
 * @param {Box} box - Where it would be
 * @param {Box[]} taken - What stands on the page
 * @param {Box} room - What it has to stay in
 * @return {{x: number, y: number, covers: number}} Pixels to the right and down, and how much
 *   it still covers there
 */
export function freePlace(box, taken, room) {
	const xs = [0, ...taken.flatMap((other) => [other.left - GAP - box.right, other.right + GAP - box.left])]
	const ys = [0, ...taken.map((other) => other.bottom + GAP - box.top)]
	let best = { x: 0, y: 0, covers: coveredBy(box, taken), distance: 0 }
	for (const x of xs) {
		for (const y of ys) {
			const place = { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y }
			if (place.left < room.left || place.right > room.right || place.top < room.top || place.bottom > room.bottom) {
				continue
			}
			const covers = coveredBy(place, taken)
			const distance = Math.hypot(x, y)
			if (covers < best.covers || (covers === best.covers && distance < best.distance)) {
				best = { x, y, covers, distance }
			}
		}
	}
	return { x: best.x, y: best.y, covers: best.covers }
}
