/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What changed between two scans. A cloud has no surface to be inside or outside of, so it
 * is measured both ways: a point of the open scan with no point of the earlier one near it is
 * added (something is there now that was not), and a point of the earlier scan with no point
 * of the open one near it is removed (something was there that is gone). Each is as far as
 * the nearest point of the other scan, found with a k-d tree of each (pointTree.js).
 *
 * Two scans of a wall that did not move never sample it at the same points, so a change has
 * to be larger than three times the spacing of the sparser scan's points to be coloured, and
 * never under 0.01 mm. A scan from one place is sparser the further it reaches from the
 * scanner, so a point is also coloured only when it is further than three times the spacing
 * of the other scan where its nearest point is. The mesh tolerance, a share of the diagonal,
 * is not used: one stray return a kilometre off would raise it past any real change. Only the
 * points coloured are returned. This runs in the print-check worker, beside the mesh Changes.
 */

import { buildPointTree } from './pointTree.js'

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
// Changes this small or smaller are never coloured, in millimetres, as for meshes
const TOLERANCE_FLOOR_MM = 0.01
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
 * The points coloured, and how far each is.
 *
 * @param {Float32Array} positions - xyz per point
 * @param {Float32Array} distance - Per point; NaN for a point not coloured
 * @param {number} sign - 1 for added, -1 for removed
 * @return {{positions: Float32Array, change: Float32Array}} The points coloured
 */
function coloured(positions, distance, sign) {
	let kept = 0
	for (let i = 0; i < distance.length; i++) {
		if (!Number.isNaN(distance[i])) {
			kept++
		}
	}
	const result = { positions: new Float32Array(kept * 3), change: new Float32Array(kept) }
	let k = 0
	for (let i = 0; i < distance.length; i++) {
		if (!Number.isNaN(distance[i])) {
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
 * The tolerance someone chose, in the positions' units, or null when they chose none: an
 * empty, zero, negative or unreadable size is the automatic one.
 *
 * @param {?number} toleranceMm - The size chosen, in millimetres
 * @param {number} millimetresPerUnit - Millimetres in one unit of the positions
 * @return {?number}
 */
export function chosenTolerance(toleranceMm, millimetresPerUnit) {
	if (!(Number.isFinite(toleranceMm) && toleranceMm > 0)) {
		return null
	}
	const unit = millimetresPerUnit > 0 && Number.isFinite(millimetresPerUnit) ? millimetresPerUnit : 1
	return toleranceMm / unit
}

/**
 * The change shown at full strength: the larger of 4 tolerances and the 95th percentile of
 * the changes coloured, so a few far points do not leave the rest too faint to see.
 *
 * @param {Float32Array} added - The changes coloured as added
 * @param {Float32Array} removed - The changes coloured as removed
 * @param {number} tolerance - The smallest change coloured
 * @return {number} The range, in the changes' units
 */
export function colourRange(added, removed, tolerance) {
	// A typed array sorts numbers without a comparison function, fast for millions of them
	const sizes = new Float32Array(added.length + removed.length)
	let finite = 0
	for (const values of [added, removed]) {
		for (const value of values) {
			if (Number.isFinite(value)) {
				sizes[finite++] = Math.abs(value)
			}
		}
	}
	const sorted = sizes.subarray(0, finite).sort()
	const percentile = finite ? sorted[Math.floor(RANGE_PERCENTILE * (finite - 1))] : 0
	return Math.max(MIN_RANGE_IN_TOLERANCES * tolerance, percentile)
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
 * @param {?number} [options.toleranceMm] - The smallest change coloured, chosen, in
 *   millimetres; none for the automatic one
 * @param {function(number, number): void} [options.onProgress] - Called as `(done, total)`, at
 *   most every 2% of the work
 * @return {{tolerance: number, range: number, largestAdded: number, largestRemoved: number,
 *   added: {positions: Float32Array, change: Float32Array},
 *   removed: {positions: Float32Array, change: Float32Array}}} In the positions' units: the
 *   smallest change coloured anywhere, the change shown at full strength, the furthest any
 *   point coloured is from the other scan each way (0 with none; Infinity when the other scan
 *   has no points), and the points coloured,
 *   `change` positive for added and negative for removed
 */
export function measureCloudChanges(open, earlier, { millimetresPerUnit = 1, toleranceMm = null, onProgress = null } = {}) {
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
	const unit = millimetresPerUnit > 0 && Number.isFinite(millimetresPerUnit) ? millimetresPerUnit : 1
	const chosen = chosenTolerance(toleranceMm, unit)
	const tolerance = chosen ?? Math.max(TOLERANCE_FLOOR_MM / unit, SPACINGS_IN_TOLERANCE * spacing)
	// A size chosen is the size coloured everywhere: where the scans are sparser than it,
	// their sampling shows as change, which says that size cannot be told apart there
	const sparseCheck = chosen === null

	// Each point against the other scan's tree; `others` holds that scan's points in the
	// tree's order, since the trees were built in place
	const measure = (positions, count, tree, others) => {
		const distance = new Float32Array(count).fill(NaN)
		let largest = 0
		for (let i = 0; i < count; i++) {
			const d = Math.sqrt(tree.nearestSq(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]))
			if (d > tolerance) {
				// Where the other scan is sparser, a point has to be further from it
				const j = sparseCheck ? tree.lastFound() : -1
				const local = j >= 0 ? Math.sqrt(tree.nearestOtherSq(others[j * 3], others[j * 3 + 1], others[j * 3 + 2])) : 0
				if (!(d <= SPACINGS_IN_TOLERANCE * local)) {
					distance[i] = d
					if (d > largest) {
						largest = d
					}
				}
			}
			advance(1)
		}
		return { distance, largest }
	}
	const added = measure(open, openCount, earlierTree, earlier)
	const removed = measure(earlier, earlierCount, openTree, open)

	const result = {
		tolerance,
		largestAdded: added.largest,
		largestRemoved: removed.largest,
		added: coloured(open, added.distance, 1),
		removed: coloured(earlier, removed.distance, -1),
	}

	result.range = colourRange(result.added.change, result.removed.change, tolerance)
	return result
}
