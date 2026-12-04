/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Separate the faces round an edge that more than two faces share, where solids touch along
 * an edge: two cubes corner to corner, two bones of a model meeting at a crease.
 *
 * Round such an edge the faces are sorted by angle and paired, each pair the two walls of one
 * solid's wedge. Each fan of faces round an end of the edge, joined through ordinary edges
 * and through those pairs, gets a vertex of its own, and each of those vertices moves a hair
 * (`separation`) into its own solid. The move is what makes it last: an STL keeps no record
 * of which faces share a vertex, so a slicer joins vertices that are in the same place and
 * would find the shared edge again.
 *
 * An edge with an odd number of faces has a face that pairs with none: it is left as it is,
 * and counted.
 *
 * Plain module, no DOM and no three.js, so the print-check worker can import it.
 */

const TAU = Math.PI * 2

/**
 * Separate the faces of every edge shared by an even number of faces into pairs.
 *
 * @param {Float64Array} points - xyz of each welded vertex
 * @param {Int32Array} tri - Welded corners, three per triangle
 * @param {object} edges - From meshTopology.buildEdges, for `tri`
 * @param {number} separation - How far each separated vertex moves into its solid
 * @return {{points: Float64Array, tri: Int32Array, split: number, left: number}} The points,
 *   with any new vertices after the others; the triangles, with their corners at the new
 *   vertices where they moved; how many edges were separated; and how many were left as
 *   they were. With nothing separated, the same arrays as were given
 */
export function splitNonManifoldEdges(points, tri, edges, separation) {
	// The half-edges of each edge shared by more than two faces
	const sharedBy = new Map()
	for (let h = 0; h < tri.length; h++) {
		const e = edges.edgeOf[h]
		if (edges.count[e] > 2) {
			let list = sharedBy.get(e)
			if (!list) {
				list = []
				sharedBy.set(e, list)
			}
			list.push(h)
		}
	}

	// Pair the faces of each edge that can be paired
	const partner = new Map()
	const wedges = new Map()
	const ends = new Set()
	let split = 0
	let left = 0
	for (const [e, halves] of sharedBy) {
		if (edges.count[e] === 255 || halves.length % 2 === 1) {
			left++
			continue
		}
		const pairs = pairRound(points, tri, halves)
		for (const { a, b, bisector } of pairs) {
			partner.set(a, face(b))
			partner.set(b, face(a))
			wedges.set(a, bisector)
			wedges.set(b, bisector)
		}
		ends.add(tri[halves[0]])
		ends.add(tri[next(halves[0])])
		split++
	}
	if (split === 0) {
		return { points, tri, split: 0, left }
	}

	// The faces round each end, by the corner they meet it at
	const round = new Map()
	for (const x of ends) {
		round.set(x, [])
	}
	for (let h = 0; h < tri.length; h++) {
		const list = round.get(tri[h])
		if (list) {
			list.push(h)
		}
	}

	const base = points.length / 3
	const out = Int32Array.from(tri)
	const placed = []
	let fresh = 0
	for (const [x, corners] of round) {
		const fans = fansAt(corners, edges, sharedBy, partner)
		if (fans.length < 2) {
			continue
		}
		fans.forEach((fan, i) => {
			const id = i === 0 ? x : base + fresh++
			// Into the solid: the wedges this fan's faces bound at the edges ending here
			let dx = 0
			let dy = 0
			let dz = 0
			for (const corner of fan) {
				for (const h of [corner, previous(corner)]) {
					const bisector = wedges.get(h)
					if (bisector) {
						dx += bisector[0]
						dy += bisector[1]
						dz += bisector[2]
					}
				}
			}
			const length = Math.hypot(dx, dy, dz)
			const scale = length > 0 ? separation / length : 0
			const place = [points[x * 3] + dx * scale, points[x * 3 + 1] + dy * scale, points[x * 3 + 2] + dz * scale]
			placed.push({ id, place })
			for (const corner of fan) {
				out[corner] = id
			}
		})
	}

	const moved = new Float64Array((base + fresh) * 3)
	moved.set(points)
	for (const { id, place } of placed) {
		moved.set(place, id * 3)
	}
	return { points: moved, tri: out, split, left }
}

/** @param {number} h - A half-edge @return {number} Its triangle */
function face(h) {
	return (h - (h % 3)) / 3
}

/** @param {number} h - A half-edge @return {number} The next half-edge of its triangle */
function next(h) {
	return h - (h % 3) + ((h % 3) + 1) % 3
}

/** @param {number} h - A half-edge @return {number} The one before it in its triangle */
function previous(h) {
	return h - (h % 3) + ((h % 3) + 2) % 3
}

/**
 * Pair the faces round one edge, each pair the two walls of one solid's wedge.
 *
 * The faces are sorted by the angle of their third vertex about the edge, u to v, by the
 * right-hand rule. A face whose half-edge runs u to v faces towards larger angles, so its
 * solid lies towards smaller ones; a face running v to u, the other way. Of the two ways to
 * pair neighbours round the circle, the one with more pairs of opposite direction wins, and
 * then the one with more pairs that run v to u then u to v, which bound a solid between them.
 * A face turned the wrong way still pairs with its neighbour, and is turned later.
 *
 * @param {Float64Array} points - xyz of each welded vertex
 * @param {Int32Array} tri - Welded corners
 * @param {number[]} halves - The edge's half-edges, an even number
 * @return {Array<{a: number, b: number, bisector: number[]}>} Each pair's half-edges, and the
 *   unit vector, square to the edge, into the wedge between them
 */
function pairRound(points, tri, halves) {
	const u = tri[halves[0]]
	const v = tri[next(halves[0])]
	const d = unit([points[v * 3] - points[u * 3], points[v * 3 + 1] - points[u * 3 + 1], points[v * 3 + 2] - points[u * 3 + 2]])
	let ref = null
	let side = null
	const faces = halves.map((h) => {
		const w = tri[next(next(h))]
		const r = [points[w * 3] - points[u * 3], points[w * 3 + 1] - points[u * 3 + 1], points[w * 3 + 2] - points[u * 3 + 2]]
		const along = r[0] * d[0] + r[1] * d[1] + r[2] * d[2]
		const across = unit([r[0] - along * d[0], r[1] - along * d[1], r[2] - along * d[2]])
		if (!ref) {
			ref = across
			side = cross(d, ref)
		}
		const angle = Math.atan2(dot(across, side), dot(across, ref))
		return { h, forward: tri[h] === u, angle: angle < 0 ? angle + TAU : angle }
	})
	faces.sort((p, q) => p.angle - q.angle)

	const k = faces.length
	let best = null
	for (const offset of [0, 1]) {
		let opposite = 0
		let bounding = 0
		const pairs = []
		for (let j = 0; j < k / 2; j++) {
			const first = faces[(offset + 2 * j) % k]
			const second = faces[(offset + 2 * j + 1) % k]
			opposite += first.forward !== second.forward ? 1 : 0
			bounding += !first.forward && second.forward ? 1 : 0
			pairs.push([first, second])
		}
		const score = opposite * (k + 1) + bounding
		if (!best || score > best.score) {
			best = { score, pairs }
		}
	}

	return best.pairs.map(([first, second]) => {
		const span = (second.angle - first.angle + TAU) % TAU
		const middle = first.angle + span / 2
		const c = Math.cos(middle)
		const s = Math.sin(middle)
		return { a: first.h, b: second.h, bisector: [c * ref[0] + s * side[0], c * ref[1] + s * side[1], c * ref[2] + s * side[2]] }
	})
}

/**
 * The fans of faces round one vertex: faces meeting it, joined across the edges that end
 * there when those are shared by exactly two faces, or by a pair from pairRound, or by an
 * odd number of faces, which are left joined.
 *
 * @param {number[]} corners - The half-edges that start at the vertex, one per face
 * @param {object} edges - From buildEdges
 * @param {Map<number, number[]>} sharedBy - Edges of more than two faces, with their half-edges
 * @param {Map<number, number>} partner - For a half-edge of a paired face, its partner's triangle
 * @return {number[][]} The fans, each its faces' corners at the vertex; the first holds the
 *   lowest-numbered face
 */
function fansAt(corners, edges, sharedBy, partner) {
	const at = new Map()
	corners.forEach((corner, i) => at.set(face(corner), i))
	const parent = corners.map((_, i) => i)
	const find = (i) => {
		while (parent[i] !== i) {
			parent[i] = parent[parent[i]]
			i = parent[i]
		}
		return i
	}
	const join = (t, other) => {
		const i = at.get(t)
		const j = at.get(other)
		if (j !== undefined) {
			parent[find(i)] = find(j)
		}
	}

	for (const corner of corners) {
		const t = face(corner)
		// The face's two edges at the vertex: the one leaving it and the one coming in
		for (const h of [corner, previous(corner)]) {
			const e = edges.edgeOf[h]
			const count = edges.count[e]
			if (count === 2) {
				const other = edges.first[e] === h ? edges.second[e] : edges.first[e]
				join(t, face(other))
			} else if (count > 2) {
				if (partner.has(h)) {
					join(t, partner.get(h))
				} else {
					for (const other of sharedBy.get(e)) {
						join(t, face(other))
					}
				}
			}
		}
	}

	const fans = new Map()
	corners.forEach((corner, i) => {
		const root = find(i)
		if (!fans.has(root)) {
			fans.set(root, [])
		}
		fans.get(root).push(corner)
	})
	return [...fans.values()]
}

/** @param {number[]} p - A vector @return {number[]} It at length 1 */
function unit(p) {
	const length = Math.hypot(p[0], p[1], p[2])
	return [p[0] / length, p[1] / length, p[2] / length]
}

/**
 * @param {number[]} p - A vector
 * @param {number[]} q - Another
 * @return {number} Their dot product
 */
function dot(p, q) {
	return p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
}

/**
 * @param {number[]} p - A vector
 * @param {number[]} q - Another
 * @return {number[]} p × q
 */
function cross(p, q) {
	return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]
}
