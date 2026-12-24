/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Separate the faces round an edge that more than two faces share, where solids meet along
 * an edge: two cubes corner to corner, two bones of a model touching at a crease, or two
 * surfaces crossing each other there.
 *
 * Each such edge's faces are paired. Two faces that the surface joins round one end of the
 * edge, without crossing a shared edge, are one surface running on through it; where that
 * does not settle it, faces are paired with their neighbours by angle, each pair the two
 * walls of one solid's wedge. Each fan of faces round an end of the edge, joined through
 * ordinary edges and through those pairs, gets a vertex of its own, and each of those
 * vertices moves a hair (`separation`): into its own solid, and away from the other copies.
 * The move is what makes it last: an STL keeps no record of which faces share a vertex, so a
 * slicer joins vertices that are in the same place and would find the shared edge again.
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
 * @param {number} separation - How far each separated vertex moves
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
	const splittable = []
	let left = 0
	for (const [e, halves] of sharedBy) {
		if (edges.count[e] === 255 || halves.length % 2 === 1) {
			left++
		} else {
			splittable.push(halves)
		}
	}
	if (splittable.length === 0) {
		return { points, tri, split: 0, left }
	}

	// The faces round each end, by the corner they meet it at
	const round = new Map()
	for (const halves of splittable) {
		round.set(tri[halves[0]], [])
		round.set(tri[next(halves[0])], [])
	}
	for (let h = 0; h < tri.length; h++) {
		const list = round.get(tri[h])
		if (list) {
			list.push(h)
		}
	}
	// Round each end, which faces the surface joins without crossing a shared edge
	const arcs = new Map()
	const arcOf = (x) => {
		if (!arcs.has(x)) {
			const groupOf = new Map()
			fansAt(round.get(x), edges, sharedBy, null).forEach((fan, i) => {
				for (const corner of fan) {
					groupOf.set(face(corner), i)
				}
			})
			arcs.set(x, groupOf)
		}
		return arcs.get(x)
	}

	// Pair the faces of each edge: as the surface runs on round either end, or else by angle
	const partner = new Map()
	const wedges = new Map()
	for (const halves of splittable) {
		const around = facesRound(points, tri, halves, separation)
		const pairs = pairByArcs(around.faces, arcOf(tri[halves[0]]))
			?? pairByArcs(around.faces, arcOf(tri[next(halves[0])]))
			?? pairByAngle(around.faces)
		for (const [first, second] of pairs) {
			const bisector = wedge(first, second, around)
			partner.set(first.h, face(second.h))
			partner.set(second.h, face(first.h))
			wedges.set(first.h, bisector)
			wedges.set(second.h, bisector)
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
		// Each fan towards the wedges its faces bound at the edges ending here; then away from
		// what the fans have in common, so that two surfaces whose solids lie on the same side
		// still come apart
		const heading = fans.map((fan) => {
			const sum = [0, 0, 0]
			for (const corner of fan) {
				for (const h of [corner, previous(corner)]) {
					const bisector = wedges.get(h)
					if (bisector) {
						sum[0] += bisector[0]
						sum[1] += bisector[1]
						sum[2] += bisector[2]
					}
				}
			}
			return unitOrZero(sum)
		})
		const common = [0, 1, 2].map((k) => heading.reduce((sum, d) => sum + d[k], 0) / heading.length)
		fans.forEach((fan, i) => {
			const id = i === 0 ? x : base + fresh++
			const apart = unitOrZero([0, 1, 2].map((k) => heading[i][k] - common[k]))
			const d = apart[0] || apart[1] || apart[2] ? apart : heading[i]
			placed.push({ id, place: [0, 1, 2].map((k) => points[x * 3 + k] + d[k] * separation) })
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
	return { points: moved, tri: out, split: splittable.length, left }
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
 * The faces round one edge, sorted by the angle of their third vertex about it, u to v, by
 * the right-hand rule. A face whose half-edge runs u to v faces towards larger angles, so its
 * solid lies towards smaller ones; a face running v to u, the other way.
 *
 * Where two solids share a face, their walls there are at the same angle. The one whose solid
 * lies towards smaller angles goes first, so that each solid's two walls are neighbours, at
 * every edge of the shared face.
 *
 * @param {Float64Array} points - xyz of each welded vertex
 * @param {Int32Array} tri - Welded corners
 * @param {number[]} halves - The edge's half-edges
 * @param {number} separation - Two faces nowhere further apart than this are at the same angle
 * @return {{faces: Array<{h: number, forward: boolean, angle: number}>, ref: number[], side: number[]}}
 *   The faces by angle, `forward` when the half-edge runs u to v; and the two unit vectors,
 *   square to the edge, that angles are measured from (0) and towards (a quarter turn)
 */
function facesRound(points, tri, halves, separation) {
	const u = tri[halves[0]]
	const v = tri[next(halves[0])]
	const d = unit([points[v * 3] - points[u * 3], points[v * 3 + 1] - points[u * 3 + 1], points[v * 3 + 2] - points[u * 3 + 2]])
	let ref = null
	let side = null
	const faces = halves.map((h) => {
		const w = tri[next(next(h))]
		const r = [points[w * 3] - points[u * 3], points[w * 3 + 1] - points[u * 3 + 1], points[w * 3 + 2] - points[u * 3 + 2]]
		const along = dot(r, d)
		const out = [r[0] - along * d[0], r[1] - along * d[1], r[2] - along * d[2]]
		const across = unit(out)
		if (!ref) {
			ref = across
			side = cross(d, ref)
		}
		const angle = Math.atan2(dot(across, side), dot(across, ref))
		return { h, forward: tri[h] === u, angle: angle < 0 ? angle + TAU : angle, reach: Math.hypot(...out) }
	})
	faces.sort((p, q) => p.angle - q.angle)
	const together = (p, q) => {
		const gap = Math.abs(p.angle - q.angle)
		return Math.min(gap, TAU - gap) * Math.min(p.reach, q.reach) <= separation
	}
	// Those just short of a full turn are beside the first ones, at 0
	while (faces.at(-1).angle > Math.PI && together(faces.at(-1), faces[0])) {
		const last = faces.pop()
		faces.unshift({ ...last, angle: last.angle - TAU })
	}
	for (let from = 0; from < faces.length;) {
		let to = from + 1
		while (to < faces.length && together(faces[from], faces[to])) {
			to++
		}
		const same = faces.slice(from, to).sort((p, q) => q.forward - p.forward)
		faces.splice(from, to - from, ...same)
		from = to
	}
	return { faces, ref, side }
}

/**
 * Pair an edge's faces by the surface round one of its ends: two faces the surface joins
 * there without crossing a shared edge are one surface running on through the edge.
 *
 * @param {Array<{h: number}>} faces - The edge's faces, from facesRound
 * @param {Map<number, number>} groupOf - Each triangle round the end, to its arc
 * @return {?Array<Array<object>>} The pairs; null unless every arc holds exactly two of them
 */
function pairByArcs(faces, groupOf) {
	const groups = new Map()
	for (const f of faces) {
		const g = groupOf.get(face(f.h))
		if (!groups.has(g)) {
			groups.set(g, [])
		}
		groups.get(g).push(f)
	}
	const pairs = [...groups.values()]
	return pairs.every((pair) => pair.length === 2) ? pairs : null
}

/**
 * Pair an edge's faces with their neighbours by angle. Of the two ways round the circle, the
 * one with more pairs of opposite direction wins, and then the one with more pairs that run
 * v to u then u to v, which bound a solid between them. A face turned the wrong way still
 * pairs with its neighbour, and is turned later.
 *
 * @param {Array<{forward: boolean}>} faces - The edge's faces, from facesRound, an even number
 * @return {Array<Array<object>>} The pairs
 */
function pairByAngle(faces) {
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
	return best.pairs
}

/**
 * The unit vector, square to the edge, into the wedge between two paired faces: from the
 * face running v to u round to the one running u to v, where their solid lies; for two
 * faces running the same way, from the one at the smaller angle round to the other.
 *
 * @param {{forward: boolean, angle: number}} p - One face, from facesRound
 * @param {{forward: boolean, angle: number}} q - The other
 * @param {{ref: number[], side: number[]}} around - From facesRound
 * @return {number[]} The bisector
 */
function wedge(p, q, { ref, side }) {
	let first = p.angle <= q.angle ? p : q
	let second = first === p ? q : p
	if (p.forward !== q.forward) {
		first = p.forward ? q : p
		second = p.forward ? p : q
	}
	const span = (second.angle - first.angle + TAU) % TAU
	const middle = first.angle + span / 2
	const c = Math.cos(middle)
	const s = Math.sin(middle)
	return [c * ref[0] + s * side[0], c * ref[1] + s * side[1], c * ref[2] + s * side[2]]
}

/**
 * The fans of faces round one vertex: faces meeting it, joined across the edges that end
 * there when those are shared by exactly two faces; and, given partners, across a shared
 * edge between the two faces of a pair, or between all the faces of an edge not paired.
 *
 * @param {number[]} corners - The half-edges that start at the vertex, one per face
 * @param {object} edges - From buildEdges
 * @param {Map<number, number[]>} sharedBy - Edges of more than two faces, with their half-edges
 * @param {?Map<number, number>} partner - For a half-edge of a paired face, its partner's
 *   triangle; null to join nothing across an edge of more than two faces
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
			} else if (count > 2 && partner) {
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

/** @param {number[]} p - A vector @return {number[]} It at length 1, or zero when it has none */
function unitOrZero(p) {
	const length = Math.hypot(p[0], p[1], p[2])
	return length > 1e-12 ? [p[0] / length, p[1] / length, p[2] / length] : [0, 0, 0]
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
