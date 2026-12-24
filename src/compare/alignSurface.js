/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The last step of Compare's Align (compare/align.js) where the other model has a surface: a
 * fit brought closer to that surface, rather than to the points sampled on it.
 *
 * Fitted to points, a round part keeps the turn it has: each of its points already has another
 * near it, and the few on a boss, a pointer or the bolt holes, which say how it is turned, are
 * left out as strays. Here a point may slide along the surface it is nearest to, so those few
 * are what holds the turn, and they count though they are still far off. A part turned by more
 * than such a feature is wide has to be turned near it first. So the places the search ended at
 * are all tried, and a part about as wide as it is deep is also tried turned about that axis,
 * by ten degrees at a time, either way up.
 */

import { apply, multiply, symmetricEigen, transpose } from './matrix3.js'

// Pairs further apart than this share of the size are left out, fewer in each round: wide
// enough at first for a feature to find where it belongs, and at last only a point's own surface
const REACH = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.05, 0.05, 0.05, 0.05, 0.02, 0.02, 0.02, 0.01, 0.01]
// Every place is tried on this many points for a few rounds, the best few with more, and the
// best of those ends with all of them
const TRY_SAMPLE = 2000
const TRY_REACH = [0.05, 0.05, 0.02, 0.02]
// Half of those are the points that tell the places apart, from the gaps at a few of them
const PROBES = 6
const CLOSE_SAMPLE = 6000
const SHORTLIST = 3
const LAST_REACH = [0.01, 0.01, 0.01]
// At most this many of the places the search ended at, each this far from the others: in
// degrees, and as a share of the size
const PLACES = 60
const APART_DEG = 5
const APART = 0.02
// A model is round about an axis when its two other extents are within this share of each other
const ROUND = 0.1
const TURN_STEP_DEG = 10
const TURNS = 2 * Math.round(360 / TURN_STEP_DEG)
// A point further than this share of the size from the nearest of the other model's is
// measured to that point rather than to its plane (a part slid past an edge is not on the plane
// beyond it), and counts for no more than this in telling fits apart
const NEAR = 0.02
// A fit has to be this much closer than the model as it is, then than the search's own, to be
// taken for it: a part that fits as well turned (a flange with bolt holes) is not turned
const CLOSER = 0.8
// A turn or move the pairs say this little about, against the one they say most about, is not
// made: about the axis of a plain disc, any turn is as good
const HELD = 1e-6

const DEGREES = Math.PI / 180

/**
 * @param {number} count - Points of the model moved
 * @return {number} At most how many points are paired in bringing a fit of it closer
 */
export function surfaceWork(count) {
	return PROBES * count
		+ (PLACES + TURNS) * (TRY_REACH.length + 1) * Math.min(count, TRY_SAMPLE)
		+ (SHORTLIST + 2) * (REACH.length + 1) * Math.min(count, CLOSE_SAMPLE)
		+ (LAST_REACH.length + 1) * count
}

/**
 * The turn about an axis.
 *
 * @param {number[]} axis - Of length 1
 * @param {number} angle - In radians
 * @return {number[][]} 3 x 3
 */
function turnAbout([x, y, z], angle) {
	const c = Math.cos(angle)
	const s = Math.sin(angle)
	const k = 1 - c
	return [
		[c + x * x * k, x * y * k - z * s, x * z * k + y * s],
		[y * x * k + z * s, c + y * y * k, y * z * k - x * s],
		[z * x * k - y * s, z * y * k + x * s, c + z * z * k],
	]
}

/**
 * The axis something spread in every direction is round about: the one the other two
 * directions, spread alike, are across.
 *
 * @param {Float32Array} vectors - xyz each
 * @param {number[]} c - What they are spread about
 * @return {?{axis: number[], across: number[]}} It, and a direction across it; null when no two
 *   directions are alike, or all three are
 */
function roundAxis(vectors, c) {
	const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
	for (let i = 0; i < vectors.length; i += 3) {
		for (let a = 0; a < 3; a++) {
			for (let b = 0; b < 3; b++) {
				m[a][b] += (vectors[i + a] - c[a]) * (vectors[i + b] - c[b])
			}
		}
	}
	const { values, vectors: axes } = symmetricEigen(m)
	const [longest, middle, shortest] = values.map((value) => Math.sqrt(Math.max(value, 0)))
	const alike = (a, b) => a - b <= ROUND * a
	if (alike(longest, middle) === alike(middle, shortest)) {
		return null
	}
	const column = (k) => axes.map((row) => row[k])
	return alike(longest, middle) ? { axis: column(2), across: column(0) } : { axis: column(0), across: column(2) }
}

/**
 * @param {object} target - The model fitted to
 * @param {{nearestSq: function(number, number, number): number, lastFound: function(): number}} target.tree -
 *   Its points, from compare/pointTree.js
 * @param {Float32Array} target.points - xyz per point, in the tree's order
 * @param {Float32Array} target.normals - A unit normal per point, in the same order
 * @param {number[]} target.centre - Their centroid
 * @param {number} target.size - The size the shares are of
 * @param {function(number): void} advance - Counts points paired
 * @return {object} What fits to it are brought closer with: `closest`, and `gaps(points, fit)`,
 *   how far each point is from its surface, from the smallest
 */
export function createSurfaceFit({ tree, points: targetPoints, normals, centre, size }, advance) {
	/**
	 * How far each point of a fit is from the target's surface.
	 *
	 * @param {Float32Array} points - xyz per point of the model moved
	 * @param {{r: number[][], t: number[]}} fit - Where it is
	 * @return {Float32Array} The gaps
	 */
	const gapsOf = (points, { r, t }) => {
		const count = points.length / 3
		const out = new Float32Array(count)
		const p = [0, 0, 0]
		for (let i = 0; i < count; i++) {
			for (let k = 0; k < 3; k++) {
				p[k] = r[k][0] * points[i * 3] + r[k][1] * points[i * 3 + 1] + r[k][2] * points[i * 3 + 2] + t[k]
			}
			const gap = Math.sqrt(tree.nearestSq(p[0], p[1], p[2]))
			const j = tree.lastFound() * 3
			out[i] = gap > NEAR * size || j < 0
				? gap
				: Math.abs((p[0] - targetPoints[j]) * normals[j] + (p[1] - targetPoints[j + 1]) * normals[j + 1] + (p[2] - targetPoints[j + 2]) * normals[j + 2])
		}
		advance(count)
		return out
	}

	/**
	 * The mean gap, a stray counted as NEAR of the size: the few points a turn is off by show.
	 *
	 * @param {Float32Array} points - xyz per point of the model moved
	 * @param {{r: number[][], t: number[]}} fit - Where it is
	 * @return {number} It
	 */
	const score = (points, fit) => {
		const limit = NEAR * size
		let sum = 0
		for (const gap of gapsOf(points, fit)) {
			sum += Math.min(gap, limit)
		}
		return sum / Math.max(points.length / 3, 1)
	}

	/**
	 * One round: every point paired with the plane of the target's point nearest to it, and the
	 * small turn and move that bring the points closest to those planes.
	 *
	 * @param {Float32Array} points - xyz per point of the model moved
	 * @param {{r: number[][], t: number[]}} fit - Where it is
	 * @param {number} reach - Pairs further apart than this are left out
	 * @return {{r: number[][], t: number[]}} Where it is then
	 */
	const round = (points, { r, t }, reach) => {
		const count = points.length / 3
		// The normal equations of the six: turns about the target's centre, in units of the
		// size so that they compare with the moves, and moves
		const m = Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0])
		const g = [0, 0, 0, 0, 0, 0]
		const row = [0, 0, 0, 0, 0, 0]
		const p = [0, 0, 0]
		const limit = reach * reach
		for (let i = 0; i < count; i++) {
			for (let k = 0; k < 3; k++) {
				p[k] = r[k][0] * points[i * 3] + r[k][1] * points[i * 3 + 1] + r[k][2] * points[i * 3 + 2] + t[k]
			}
			if (tree.nearestSq(p[0], p[1], p[2]) > limit) {
				continue
			}
			const j = tree.lastFound() * 3
			const [nx, ny, nz] = [normals[j], normals[j + 1], normals[j + 2]]
			const off = (p[0] - targetPoints[j]) * nx + (p[1] - targetPoints[j + 1]) * ny + (p[2] - targetPoints[j + 2]) * nz
			const [x, y, z] = [(p[0] - centre[0]) / size, (p[1] - centre[1]) / size, (p[2] - centre[2]) / size]
			row[0] = y * nz - z * ny
			row[1] = z * nx - x * nz
			row[2] = x * ny - y * nx
			row[3] = nx
			row[4] = ny
			row[5] = nz
			for (let a = 0; a < 6; a++) {
				g[a] -= row[a] * off
				for (let b = a; b < 6; b++) {
					m[a][b] += row[a] * row[b]
				}
			}
		}
		advance(count)
		for (let a = 0; a < 6; a++) {
			for (let b = 0; b < a; b++) {
				m[a][b] = m[b][a]
			}
		}
		const { values, vectors } = symmetricEigen(m)
		const step = [0, 0, 0, 0, 0, 0]
		for (let k = 0; k < 6; k++) {
			if (values[k] > HELD * values[0]) {
				const along = vectors.reduce((sum, column, a) => sum + column[k] * g[a], 0) / values[k]
				for (let a = 0; a < 6; a++) {
					step[a] += vectors[a][k] * along
				}
			}
		}
		const angle = Math.hypot(step[0], step[1], step[2])
		if (!Number.isFinite(angle)) {
			return { r, t }
		}
		const turn = angle > 0 ? turnAbout([step[0] / angle, step[1] / angle, step[2] / angle], angle / size) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
		const moved = apply(turn, t.map((value, k) => value - centre[k]))
		return { r: multiply(turn, r), t: moved.map((value, k) => value + centre[k] + step[k + 3]) }
	}

	const closer = (points, fit, reaches) => reaches.reduce((now, reach) => round(points, now, reach * size), fit)

	/**
	 * Whether two fits put a model in different places.
	 *
	 * @param {{r: number[][], t: number[]}} a - One
	 * @param {{r: number[][], t: number[]}} b - The other
	 * @param {number[]} c - The model's centroid
	 * @return {boolean} Whether they do
	 */
	const apart = (a, b, c) => {
		const [pa, pb] = [a, b].map((fit) => apply(fit.r, c).map((value, k) => value + fit.t[k]))
		const together = multiply(transpose(a.r), b.r)
		const trace = together[0][0] + together[1][1] + together[2][2]
		return trace < 1 + 2 * Math.cos(APART_DEG * DEGREES) || Math.hypot(...pa.map((value, k) => value - pb[k])) > APART * size
	}

	/**
	 * A fit, turned about where it puts the model's centroid.
	 *
	 * @param {{r: number[][], t: number[]}} fit - The fit
	 * @param {number[][]} turn - The turn
	 * @param {number[]} c - The model's centroid
	 * @return {{r: number[][], t: number[]}} It, turned
	 */
	const turned = (fit, turn, c) => {
		const at = apply(fit.r, c).map((value, k) => value + fit.t[k])
		const from = apply(turn, fit.t.map((value, k) => value - at[k]))
		return { r: multiply(turn, fit.r), t: from.map((value, k) => value + at[k]) }
	}

	/**
	 * The points that tell some places apart, half as many as each is tried on: on a round part
	 * those of its boss or its pointer, among thousands that fit as well however it is turned.
	 *
	 * @param {Float32Array} points - xyz per point of the model moved
	 * @param {Array<{r: number[][], t: number[]}>} places - The places
	 * @return {Float32Array} Those furthest from the target at a few of the places
	 */
	const telling = (points, places) => {
		const off = new Float32Array(points.length / 3)
		for (let k = 0; k < PROBES; k++) {
			const gaps = gapsOf(points, places[Math.floor((k * places.length) / PROBES)])
			for (let i = 0; i < off.length; i++) {
				off[i] += Math.min(gaps[i], NEAR * size)
			}
		}
		const most = Uint32Array.from(off.keys()).sort((a, b) => off[b] - off[a]).subarray(0, TRY_SAMPLE / 2)
		return Float32Array.from({ length: most.length * 3 }, (_, i) => points[most[Math.floor(i / 3)] * 3 + (i % 3)])
	}

	/**
	 * The fit closest to the target's surface.
	 *
	 * @param {Float32Array} points - xyz per point of the model moved
	 * @param {function(number): Float32Array} fewer - At most so many of them, spread over it
	 * @param {number[]} c - Their centroid
	 * @param {{r: number[][], t: number[]}} asItIs - Where the model is before it is fitted
	 * @param {{r: number[][], t: number[]}} found - The fit the search chose
	 * @param {Array<{r: number[][], t: number[]}>} ends - Where the search ended, the best first
	 * @return {{r: number[][], t: number[]}} The first of those that no other is clearly closer
	 *   than, brought closer
	 */
	const closest = (points, fewer, c, asItIs, found, ends) => {
		const places = []
		for (const end of ends) {
			if (places.length < PLACES && places.every((place) => apart(place, end, c))) {
				places.push(end)
			}
		}
		const round = roundAxis(targetPoints, centre) ?? roundAxis(normals, [0, 0, 0])
		if (round) {
			const over = turned(found, turnAbout(round.across, Math.PI), c)
			for (let angle = 0; angle < 360; angle += TURN_STEP_DEG) {
				const turn = turnAbout(round.axis, angle * DEGREES)
				places.push(turned(found, turn, c), turned(over, turn, c))
			}
		}
		const [spread, own] = [fewer(TRY_SAMPLE / 2), telling(points, places)]
		const few = new Float32Array(spread.length + own.length)
		few.set(spread)
		few.set(own, spread.length)
		const tried = places.map((place) => {
			const fit = closer(few, place, TRY_REACH)
			return { fit, score: score(few, fit) }
		}).sort((a, b) => a.score - b.score)

		const shortlist = []
		for (const { fit } of tried) {
			if (shortlist.length < SHORTLIST && shortlist.every((other) => apart(other, fit, c))) {
				shortlist.push(fit)
			}
		}
		const more = fewer(CLOSE_SAMPLE)
		let best = null
		let least = Infinity
		for (const fit of [asItIs, found, ...shortlist]) {
			const other = closer(more, fit, REACH)
			const its = score(more, other)
			if (!best || its < least * CLOSER) {
				best = other
				least = its
			}
		}
		return closer(points, best, LAST_REACH)
	}

	return { closest, gaps: (points, fit) => gapsOf(points, fit).sort() }
}
