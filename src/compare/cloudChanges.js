/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * What changed between two scans. A cloud has no surface to be inside or outside of, so it
 * is measured both ways: a point of the open scan with no point of the earlier one near it is
 * added (something is there now that was not), and a point of the earlier scan with no point
 * of the open one near it is removed (something was there that is gone). Each is as far as
 * the nearest point of the other scan, found with a k-d tree of each (pointTree.js).
 *
 * Two scans of a wall that did not move never sample it at the same points, so a change has
 * to be larger than three times the spacing of the sparser scan's points, as well as the mesh
 * tolerance, to be coloured. Only the points coloured are returned. This runs in the
 * print-check worker, beside the mesh Changes.
 */

import { buildPointTree } from './pointTree.js'
import { changeTolerance } from './versionChanges.js'

// How many points the spacing is measured at, spread evenly over the cloud
const SPACING_SAMPLE = 2048
// A change is coloured when larger than this many times the sparser scan's spacing
// (3: a randomly thinned scan has no point within 2 spacings of 1 place in 16, and within 3
// of 1 in 500)
const SPACINGS_IN_TOLERANCE = 3
// The colours are at full strength from this share of the coloured points on, so a few far
// points do not leave the rest too faint to see
const RANGE_PERCENTILE = 0.95
// And never at full strength under this many tolerances, as for meshes
const MIN_RANGE_IN_TOLERANCES = 4
// Building a tree counts as this many points measured, for each of its points
const BUILD_WEIGHT = 0.25

/**
 * The median distance from a point to its nearest other point.
 *
 * @param {Float32Array} positions - xyz per point
 * @param {object} tree - buildPointTree(positions)
 * @return {number} The spacing; 0 for fewer than two points apart
 */
function spacingOf(positions, tree) {
	const count = tree.count
	const step = Math.max(1, Math.floor(count / SPACING_SAMPLE))
	const found = []
	for (let i = 0; i < count; i += step) {
		const d = tree.nearestOtherSq(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
		if (Number.isFinite(d)) {
			found.push(Math.sqrt(d))
		}
	}
	if (found.length === 0) {
		return 0
	}
	found.sort((a, b) => a - b)
	return found[Math.floor(found.length / 2)]
}

/**
 * The diagonal of the points' box.
 *
 * @param {Float32Array} positions - xyz per point
 * @return {number} 0 for no points
 */
function diagonalOf(positions) {
	if (positions.length < 3) {
		return 0
	}
	const min = [Infinity, Infinity, Infinity]
	const max = [-Infinity, -Infinity, -Infinity]
	for (let i = 0; i + 2 < positions.length; i += 3) {
		for (let k = 0; k < 3; k++) {
			const value = positions[i + k]
			if (value < min[k]) {
				min[k] = value
			}
			if (value > max[k]) {
				max[k] = value
			}
		}
	}
	return Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])
}

/**
 * The points further than the tolerance, and how far each is.
 *
 * @param {Float32Array} positions - xyz per point
 * @param {Float32Array} distance - Per point
 * @param {number} tolerance - Distances this small or smaller are left out
 * @param {number} sign - 1 for added, -1 for removed
 * @return {{positions: Float32Array, change: Float32Array}} The points coloured
 */
function coloured(positions, distance, tolerance, sign) {
	let kept = 0
	for (let i = 0; i < distance.length; i++) {
		if (distance[i] > tolerance) {
			kept++
		}
	}
	const result = { positions: new Float32Array(kept * 3), change: new Float32Array(kept) }
	let k = 0
	for (let i = 0; i < distance.length; i++) {
		if (distance[i] > tolerance) {
			result.positions[k * 3] = positions[i * 3]
			result.positions[k * 3 + 1] = positions[i * 3 + 1]
			result.positions[k * 3 + 2] = positions[i * 3 + 2]
			result.change[k] = sign * distance[i]
			k++
		}
	}
	return result
}

/**
 * Measure what changed between two scans, both given in the same space, placed as the
 * Overlay places them. The arrays are reordered, in place, so a worker measures its own
 * copies without copying them again; the points coloured come back in that order.
 *
 * @param {Float32Array} open - xyz per point of the open scan
 * @param {Float32Array} earlier - xyz per point of the earlier scan
 * @param {object} [options] - Options
 * @param {number} [options.millimetresPerUnit] - Millimetres in one unit of the positions
 * @param {function(number, number): void} [options.onProgress] - Called as `(done, total)`, at
 *   most every 2% of the work
 * @return {{tolerance: number, range: number, largestAdded: number, largestRemoved: number,
 *   added: {positions: Float32Array, change: Float32Array},
 *   removed: {positions: Float32Array, change: Float32Array}}} In the positions' units: the
 *   smallest change coloured, the change shown at full strength, the furthest any point
 *   moved each way (Infinity when the other scan has no points), and the points coloured,
 *   `change` positive for added and negative for removed
 */
export function measureCloudChanges(open, earlier, { millimetresPerUnit = 1, onProgress = null } = {}) {
	const openCount = Math.floor(open.length / 3)
	const earlierCount = Math.floor(earlier.length / 3)
	const total = Math.ceil(openCount * BUILD_WEIGHT) + Math.ceil(earlierCount * BUILD_WEIGHT) + openCount + earlierCount
	const step = Math.max(1, Math.floor(total / 50))
	let done = 0
	let reported = 0
	const advance = (by) => {
		done += by
		if (onProgress && (done - reported >= step || done === total)) {
			reported = done
			onProgress(done, total)
		}
	}

	const earlierTree = buildPointTree(earlier, { inPlace: true })
	advance(Math.ceil(earlierCount * BUILD_WEIGHT))
	const openTree = buildPointTree(open, { inPlace: true })
	advance(Math.ceil(openCount * BUILD_WEIGHT))

	const spacing = Math.max(spacingOf(open, openTree), spacingOf(earlier, earlierTree))
	const tolerance = Math.max(changeTolerance(diagonalOf(open), millimetresPerUnit), SPACINGS_IN_TOLERANCE * spacing)

	const measure = (positions, count, tree) => {
		const distance = new Float32Array(count)
		let largest = 0
		for (let i = 0; i < count; i++) {
			const d = Math.sqrt(tree.nearestSq(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]))
			distance[i] = d
			if (d > largest) {
				largest = d
			}
			advance(1)
		}
		return { distance, largest }
	}
	const added = measure(open, openCount, earlierTree)
	const removed = measure(earlier, earlierCount, openTree)

	const result = {
		tolerance,
		largestAdded: added.largest,
		largestRemoved: removed.largest,
		added: coloured(open, added.distance, tolerance, 1),
		removed: coloured(earlier, removed.distance, tolerance, -1),
	}

	// A typed array sorts numbers without a comparison function, fast for millions of them
	const sizes = new Float32Array(result.added.change.length + result.removed.change.length)
	let finite = 0
	for (const values of [result.added.change, result.removed.change]) {
		for (const value of values) {
			if (Number.isFinite(value)) {
				sizes[finite++] = Math.abs(value)
			}
		}
	}
	const sorted = sizes.subarray(0, finite).sort()
	const percentile = finite ? sorted[Math.floor(RANGE_PERCENTILE * (finite - 1))] : 0
	result.range = Math.max(MIN_RANGE_IN_TOLERANCES * tolerance, percentile)
	return result
}
