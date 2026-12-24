/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A model's surface measured between its vertices as well as at them.
 *
 * A flat face of a CAD part has no vertices but at its corners, and those often stay where
 * they were when the face changes: the rim of a hole drilled through a plate lies on the
 * plate's old faces, and so do the corners of a plate made thinner. So each part is cut up
 * for measuring, its long edges halved until none is longer than a share of the model, and
 * then an edge of its own, shorter than that, whose two ends did not change is halved where
 * its middle did (a hole's wall through a thin sheet).
 *
 * A triangle is cut along the edges that are halved, and the triangle beside it halves the
 * same ones, so the pieces meet with no gaps. What is measured is capped: a model of very many
 * triangles is measured at its vertices, which are close enough together to say what changed.
 */

import { measureBounds, weldTolerance, weldVertices } from '../printCheck/meshWeld.js'

// Edges are halved until none is longer than this share of the model's diagonal: fine enough
// for the colours to follow a hole's edge, some 100,000 triangles for a plain part
const LONGEST_SHARE_OF_DIAGONAL = 1 / 120
// At most this many points measured besides a model's own vertices: a second or so
export const EXTRA_POINTS = 300000
// Tells an edge by its two joined vertices, as one number
const EDGE = 2 ** 26

/**
 * One part, as it is cut.
 *
 * @param {{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}} part - The part
 * @param {function(number, number, number): number} measure - How far a point changed
 * @return {object} `positions`, `ids` (the joined vertex each is) and `distance` per vertex,
 *   `index` and `face` (the part's own triangle each piece is of) per piece, and `parents`
 */
function startOf(part, measure) {
	const { positions } = part
	const count = Math.floor(positions.length / 3)
	// A vertex repeated at the same place (every corner of an STL) is measured once
	const bounds = measureBounds(positions)
	const { ids, representative, count: joined } = weldVertices(positions, weldTolerance(bounds), bounds)
	const measured = new Float32Array(joined).fill(NaN)
	const distance = new Float32Array(count)
	for (let v = 0; v < count; v++) {
		const id = ids[v]
		if (id < 0) {
			measure(null)
			continue
		}
		if (Number.isNaN(measured[id])) {
			const r = representative[id] * 3
			measured[id] = measure(positions[r], positions[r + 1], positions[r + 2])
		} else {
			measure(null)
		}
		distance[v] = measured[id]
	}
	const corners = part.index ? part.index.length : count
	const index = part.index ? part.index.subarray(0, corners - (corners % 3)) : Uint32Array.from({ length: corners - (corners % 3) }, (_, i) => i)
	return { own: count, joined, positions, ids, distance, index, face: null, parents: [] }
}

/**
 * The square of the distance between two vertices of a part.
 *
 * @param {Float32Array} positions - xyz per vertex
 * @param {number} a - One vertex
 * @param {number} b - The other
 * @return {number} Its square
 */
function apart(positions, a, b) {
	const x = positions[a * 3] - positions[b * 3]
	const y = positions[a * 3 + 1] - positions[b * 3 + 1]
	const z = positions[a * 3 + 2] - positions[b * 3 + 2]
	return x * x + y * y + z * z
}

/**
 * The edges of a part to halve in one round.
 *
 * @param {object} part - From startOf
 * @param {number} longest - Edges longer than this are
 * @param {number} room - How many more points may be measured
 * @param {function(number, number): boolean} [wanted] - Whether to, by an edge's two vertices
 * @return {?{halved: Map<number, number>, pairs: number[]}} The vertex halving each edge, and
 *   the two ends of each; null when there is not the room
 */
function edgesToHalve(part, longest, room, wanted = () => true) {
	const { positions, ids, distance, index } = part
	const halved = new Map()
	const pairs = []
	const limit = longest * longest
	for (let i = 0; i < index.length; i++) {
		const a = index[i]
		const b = index[i % 3 === 2 ? i - 2 : i + 1]
		// A vertex that is not finite has no joined one: its edges are left whole
		if (!(apart(positions, a, b) > limit) || ids[a] < 0 || ids[b] < 0 || !wanted(a, b)) {
			continue
		}
		const key = Math.min(ids[a], ids[b]) * EDGE + Math.max(ids[a], ids[b])
		if (halved.has(key)) {
			continue
		}
		if (halved.size >= room) {
			return null
		}
		halved.set(key, distance.length + pairs.length / 2)
		pairs.push(a, b)
	}
	return { halved, pairs }
}

/**
 * Of some edges, those whose middle changed.
 *
 * @param {object} part - From startOf
 * @param {object} edges - From edgesToHalve
 * @param {function(number, number, number): number} measure - How far a point changed
 * @param {number} tolerance - The smallest change that counts
 * @return {object} Those edges, as edgesToHalve gives them
 */
function changedInTheMiddle(part, edges, measure, tolerance) {
	const { positions, distance } = part
	const { halved, pairs } = edges
	const kept = { halved: new Map(), pairs: [] }
	for (const [key, vertex] of halved) {
		const p = (vertex - distance.length) * 2
		const [a, b] = [pairs[p] * 3, pairs[p + 1] * 3]
		const change = measure((positions[a] + positions[b]) / 2, (positions[a + 1] + positions[b + 1]) / 2, (positions[a + 2] + positions[b + 2]) / 2)
		if (Math.abs(change) > tolerance) {
			kept.halved.set(key, distance.length + kept.pairs.length / 2)
			kept.pairs.push(pairs[p], pairs[p + 1])
		}
	}
	return kept
}

/**
 * Halve a part's edges, and cut the triangles they are of.
 *
 * @param {object} part - From startOf, changed in place
 * @param {object} edges - From edgesToHalve
 * @param {function(number, number, number): number} measure - How far a point changed
 */
function halve(part, edges, measure) {
	const { halved, pairs } = edges
	const before = part.distance.length
	const count = before + pairs.length / 2
	const positions = new Float32Array(count * 3)
	const ids = new Int32Array(count)
	const distance = new Float32Array(count)
	positions.set(part.positions.subarray(0, before * 3))
	ids.set(part.ids)
	distance.set(part.distance)
	for (let v = before; v < count; v++) {
		const p = (v - before) * 2
		for (let k = 0; k < 3; k++) {
			positions[v * 3 + k] = (positions[pairs[p] * 3 + k] + positions[pairs[p + 1] * 3 + k]) / 2
		}
		ids[v] = part.joined++
		distance[v] = measure(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2])
	}

	const { index } = part
	const middle = (a, b) => halved.get(Math.min(ids[a], ids[b]) * EDGE + Math.max(ids[a], ids[b])) ?? -1
	const whole = []
	const pieces = []
	const faces = []
	for (let t = 0; t < index.length; t += 3) {
		const corners = [index[t], index[t + 1], index[t + 2]]
		const middles = corners.map((corner, k) => middle(corner, corners[(k + 1) % 3]))
		const cuts = middles.filter((v) => v >= 0).length
		const face = part.face ? part.face[t / 3] : t / 3
		if (cuts === 0) {
			whole.push(t)
			continue
		}
		// Turned so that the edge halved is the first (of two halved, the one after it too)
		const turn = cuts === 1 ? middles.findIndex((v) => v >= 0) : (cuts === 2 ? (middles.findIndex((v) => v < 0) + 1) % 3 : 0)
		const [a, b, c] = [0, 1, 2].map((k) => corners[(k + turn) % 3])
		const [ab, bc, ca] = [0, 1, 2].map((k) => middles[(k + turn) % 3])
		if (cuts === 1) {
			pieces.push(a, ab, c, ab, b, c)
		} else if (cuts === 2) {
			pieces.push(ab, b, bc, a, ab, bc, a, bc, c)
		} else {
			pieces.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
		}
		for (let k = 0; k <= cuts; k++) {
			faces.push(face)
		}
	}
	const next = new Uint32Array(whole.length * 3 + pieces.length)
	const face = new Uint32Array(whole.length + faces.length)
	whole.forEach((t, i) => {
		next.set(index.subarray(t, t + 3), i * 3)
		face[i] = part.face ? part.face[t / 3] : t / 3
	})
	next.set(pieces, whole.length * 3)
	face.set(faces, whole.length)
	part.parents.push(pairs)
	Object.assign(part, { positions, ids, distance, index: next, face })
}

/**
 * A part's pieces in the order of its own triangles.
 *
 * @param {object} part - From startOf, cut
 * @return {?{parents: Uint32Array, index: Uint32Array, starts: Uint32Array}} The two vertices
 *   each new vertex is halfway between, both before it; the pieces, three vertices each; and
 *   where the pieces of each of its triangles start, with their number last. Null when the
 *   part was not cut
 */
function cutOf(part) {
	if (!part.face) {
		return null
	}
	const { index, face } = part
	const starts = new Uint32Array(part.faces + 1)
	for (const f of face) {
		starts[f + 1]++
	}
	for (let f = 0; f < part.faces; f++) {
		starts[f + 1] += starts[f]
	}
	const at = starts.slice()
	const sorted = new Uint32Array(index.length)
	for (let t = 0; t < face.length; t++) {
		sorted.set(index.subarray(t * 3, t * 3 + 3), at[face[t]]++ * 3)
	}
	const parents = new Uint32Array((part.distance.length - part.own) * 2)
	let p = 0
	for (const pairs of part.parents) {
		parents.set(pairs, p)
		p += pairs.length
	}
	return { parents, index: sorted, starts }
}

/**
 * Measure a surface, cut finely enough to see what changed on it.
 *
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} parts - Its parts
 * @param {function(number, number, number): number} signedDistance - How far a point changed
 * @param {object} options - Options
 * @param {number} options.diagonal - The model's diagonal, in the parts' units
 * @param {number} options.tolerance - The smallest change that counts, in the same units
 * @param {function(): void} [options.onPoint] - Called once per vertex and per point measured,
 *   at most the vertices and EXTRA_POINTS times
 * @return {Array<{positions: Float32Array, distance: Float32Array, cut: ?object}>} Per part, its
 *   vertices and after them those it was cut at, the change at each, and how it was cut (cutOf)
 */
export function measureFinely(parts, signedDistance, { diagonal, tolerance, onPoint = () => {} }) {
	const measure = (x, y, z) => {
		onPoint()
		return x === null ? 0 : signedDistance(x, y, z)
	}
	const cuts = parts.map((part) => {
		const started = startOf(part, measure)
		started.faces = started.index.length / 3
		return started
	})
	let room = EXTRA_POINTS

	/**
	 * Halve every part's edges longer than a length, once, or none when there is not the room.
	 *
	 * @param {number} longest - The length
	 * @param {boolean} [hidden] - Only the part's own edges whose ends did not change and
	 *   whose middle did
	 * @return {number} How many points that took
	 */
	const round = (longest, hidden = false) => {
		let left = room
		const edges = []
		for (const part of cuts) {
			const { own, distance } = part
			const still = (v) => v < own && Math.abs(distance[v]) <= tolerance
			const found = edgesToHalve(part, longest, left, hidden ? (a, b) => still(a) && still(b) : undefined)
			if (!found) {
				return 0
			}
			left -= found.halved.size
			edges.push(found)
		}
		const taken = room - left
		room = left
		cuts.forEach((part, i) => {
			const found = hidden ? changedInTheMiddle(part, edges[i], measure, tolerance) : edges[i]
			if (found.pairs.length > 0) {
				halve(part, found, measure)
			}
		})
		return taken
	}

	const longest = diagonal * LONGEST_SHARE_OF_DIAGONAL
	if (longest > 0 && Number.isFinite(longest)) {
		// The longest edges first, so that a model there is not the room to cut this finely is
		// cut evenly. No edge is longer than the diagonal
		for (let length = diagonal / 2; length > longest / 2; length /= 2) {
			while (round(Math.max(length, longest)) > 0) {
				// Halved once more, until none is longer
			}
		}
		// A change in the middle of an edge is at most half as large as the edge is long
		round(2 * tolerance, true)
	}
	return cuts.map((part) => ({ positions: part.positions, distance: part.distance, cut: cutOf(part) }))
}
