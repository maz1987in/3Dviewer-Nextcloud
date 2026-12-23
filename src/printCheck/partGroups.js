/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which of a model's meshes are pieces of one surface.
 *
 * A glTF holds a mesh for each material, so a plate whose screw holes are painted comes as
 * two: the plate, open at every hole, and the holes' walls, open at both ends. Neither is a
 * solid, and mending each on its own plugs the holes. Together they are closed. So meshes
 * whose open edges run along one another are looked at, and mended, as one.
 *
 * Going by whole rims, not by single edges: two open boxes that meet along one edge share it
 * too, and are two parts. A rim (open edges that hang together) joins its mesh to others when
 * at least half its length runs along theirs. Rims a compressed file rounded apart count as
 * running along one another (rimMatch.js).
 *
 * Plain module, no DOM and no three.js, so the print-check worker can import it.
 */

import { buildEdges, THIN_SHARE_OF_TOLERANCE, usableTriangles } from './meshTopology.js'
import { measureBounds, weldTolerance, weldVertices } from './meshWeld.js'
import { matchRims } from './rimMatch.js'
import { mirrors } from './surfaceMeasures.js'

// A rim joins its mesh to others when this much of it runs along theirs
const JOINED_SHARE = 0.5

/**
 * @param {number[]} parent - Each item's parent
 * @param {number} i - An item
 * @return {number} The one that stands for its set
 */
function rootOf(parent, i) {
	while (parent[i] !== i) {
		parent[i] = parent[parent[i]]
		i = parent[i]
	}
	return i
}

/**
 * Put a point through a matrix.
 *
 * @param {ArrayLike<number>} positions - xyz per vertex
 * @param {number} v - The vertex
 * @param {?ArrayLike<number>} e - A Matrix4's 16 elements, column-major; null leaves it there
 * @return {number[]} Where it is
 */
function placed(positions, v, e) {
	const x = positions[v * 3]
	const y = positions[v * 3 + 1]
	const z = positions[v * 3 + 2]
	if (!e) {
		return [x, y, z]
	}
	const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15])
	return [(e[0] * x + e[4] * y + e[8] * z + e[12]) * w, (e[1] * x + e[5] * y + e[9] * z + e[13]) * w, (e[2] * x + e[6] * y + e[10] * z + e[14]) * w]
}

/**
 * @param {ArrayLike<number>} positions - xyz per vertex
 * @param {?ArrayLike<number>} matrix - Where the vertices go, as for `placed`
 * @return {number} The diagonal of the box round them there
 */
function diagonal(positions, matrix) {
	const world = new Float64Array(Math.floor(positions.length / 3) * 3)
	for (let v = 0; v * 3 < world.length; v++) {
		world.set(placed(positions, v, matrix), v * 3)
	}
	const { min, max } = measureBounds(world)
	return Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2])
}

/**
 * A mesh's open edges, in its own space.
 *
 * @param {{positions: ArrayLike<number>, index: ?ArrayLike<number>}} part - The mesh
 * @return {{ids: Int32Array, representative: Int32Array, ends: number[]}} Each vertex's joined
 *   vertex, the vertex each of those keeps the place of, and the edges, two joined vertices each
 */
function openEdges({ positions, index }) {
	const bounds = measureBounds(positions)
	const tolerance = weldTolerance(bounds)
	const weld = weldVertices(positions, tolerance, bounds)
	const { tri } = usableTriangles(positions, index, weld, tolerance * THIN_SHARE_OF_TOLERANCE)
	const edges = buildEdges(tri)
	const ends = []
	for (let e = 0; e < edges.edges; e++) {
		if (edges.count[e] === 1) {
			const h = edges.first[e]
			ends.push(tri[h], tri[h - (h % 3) + ((h % 3) + 1) % 3])
		}
	}
	return { ids: weld.ids, representative: weld.representative, ends }
}

/**
 * Meshes as one, in the space their matrices put them in, the rims that run along one
 * another given the very same corners.
 *
 * @param {number[]} members - Which parts
 * @param {Array<{positions: ArrayLike<number>, index: ?ArrayLike<number>}>} parts - The parts
 * @param {?ArrayLike<number>[]} matrices - Each part's matrix, or null for parts already in place
 * @param {Array<{ids: Int32Array}>} rims - Each part's open edges
 * @param {Array<Map<number, number[]>>} corners - Each part's joined vertices on a rim, to
 *   where they are to be
 * @return {{positions: Float32Array|Float64Array, index: Uint32Array}} The mesh
 */
function merge(members, parts, matrices, rims, corners) {
	const vertices = members.reduce((sum, i) => sum + Math.floor(parts[i].positions.length / 3), 0)
	const indices = members.reduce((sum, i) => sum + (parts[i].index?.length ?? Math.floor(parts[i].positions.length / 3)), 0)
	const plain = !matrices && members.every((i) => parts[i].positions instanceof Float32Array)
	const positions = new (plain ? Float32Array : Float64Array)(vertices * 3)
	const index = new Uint32Array(indices)
	let vertex = 0
	let at = 0
	for (const i of members) {
		const { positions: own, index: ownIndex } = parts[i]
		const matrix = matrices?.[i] ?? null
		const count = Math.floor(own.length / 3)
		for (let v = 0; v < count; v++) {
			positions.set(corners[i].get(rims[i].ids[v]) ?? placed(own, v, matrix), (vertex + v) * 3)
		}
		const total = ownIndex?.length ?? count
		const turned = matrix && mirrors(matrix)
		for (let k = 0; k < total; k++) {
			// A mirrored part's faces point the other way once it is in place
			const from = turned && k % 3 !== 0 ? k - (k % 3) + (3 - (k % 3)) : k
			index[at + k] = vertex + (ownIndex ? ownIndex[from] : from)
		}
		vertex += count
		at += total
	}
	return { positions, index }
}

/**
 * A model's meshes, those that are pieces of one surface together.
 *
 * @param {Array<{positions: ArrayLike<number>, index: ?ArrayLike<number>}>} parts - The meshes
 * @param {object} [options] - Options
 * @param {?ArrayLike<number>[]} [options.matrices] - Each one's world matrix, 16 elements;
 *   null for meshes already in the world
 * @param {number} [options.millimetresPerUnit] - Millimetres in one unit of the world
 * @param {function(number): boolean} [options.mayBeOpen] - Whether a part, by its place in the
 *   list, can have an open edge: one known to be closed is not gone through again
 * @return {Array<{members: number[], mesh: ?{positions: Float32Array|Float64Array, index: Uint32Array}}>}
 *   In the order of their first parts: the parts, and them as one mesh in the world; no mesh
 *   for a part on its own
 */
export function groupParts(parts, { matrices = null, millimetresPerUnit = 1, mayBeOpen = () => true } = {}) {
	const alone = () => parts.map((_, i) => ({ members: [i], mesh: null }))
	if (parts.length < 2) {
		return alone()
	}

	// Every part's rims, a geometry drawn more than once gone through once
	const known = new Map()
	const rims = parts.map((part, i) => {
		if (!mayBeOpen(i)) {
			return null
		}
		if (!known.has(part)) {
			known.set(part, openEdges(part))
		}
		return known.get(part)
	})
	if (rims.filter((rim) => rim?.ends.length).length < 2) {
		return alone()
	}

	// Their corners in the world, and which of them are one place
	const places = []
	const cornerOf = rims.map((rim, i) => {
		const own = new Map()
		for (const v of rim?.ends ?? []) {
			if (!own.has(v)) {
				own.set(v, places.length / 3)
				places.push(...placed(parts[i].positions, rim.representative[v], matrices?.[i]))
			}
		}
		return own
	})
	const points = Float64Array.from(places)
	const bounds = measureBounds(points)
	const { ids, representative } = weldVertices(points, weldTolerance(bounds, millimetresPerUnit), bounds)
	const whereIs = (place) => {
		const r = representative[place] * 3
		return [points[r], points[r + 1], points[r + 2]]
	}
	const between = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

	// Those that rounding took apart too
	const near = []
	rims.forEach((rim, i) => {
		for (let k = 0; k < (rim?.ends.length ?? 0); k += 2) {
			const ends = [rim.ends[k], rim.ends[k + 1]].map((v) => ids[cornerOf[i].get(v)])
			if (ends[0] >= 0 && ends[1] >= 0 && ends[0] !== ends[1]) {
				near.push({ part: i, ends, length: between(whereIs(ends[0]), whereIs(ends[1])) })
			}
		}
	})
	const moved = matchRims(near, whereIs, (i) => diagonal(parts[i].positions, matrices?.[i]))
	moved.forEach((to, from) => { representative[from] = representative[to] })
	ids.forEach((place, corner) => { ids[corner] = moved.get(place) ?? place })
	const placeAt = (corner) => whereIs(ids[corner])

	// Each open edge between two places, with who has it; and each part's rims, by its corners
	const parent = Array.from({ length: ids.length }, (_, i) => i)
	const edges = new Map()
	const all = []
	rims.forEach((rim, i) => {
		for (let k = 0; k < (rim?.ends.length ?? 0); k += 2) {
			const a = cornerOf[i].get(rim.ends[k])
			const b = cornerOf[i].get(rim.ends[k + 1])
			if (ids[a] < 0 || ids[b] < 0 || ids[a] === ids[b]) {
				continue
			}
			parent[rootOf(parent, a)] = rootOf(parent, b)
			const key = Math.min(ids[a], ids[b]) * ids.length + Math.max(ids[a], ids[b])
			const edge = { part: i, corner: a, key, length: between(placeAt(a), placeAt(b)) }
			all.push(edge)
			edges.set(key, [...(edges.get(key) ?? []), edge])
		}
	})
	const beside = (edge) => {
		const here = edges.get(edge.key)
		return here.length === 2 ? here.find(({ part }) => part !== edge.part) : undefined
	}
	const lengths = new Map()
	for (const edge of all) {
		const rim = rootOf(parent, edge.corner)
		const sum = lengths.get(rim) ?? { whole: 0, shared: 0 }
		sum.whole += edge.length
		sum.shared += beside(edge) ? edge.length : 0
		lengths.set(rim, sum)
	}

	// Parts whose rims run along one another are one
	const groupOf = parts.map((_, i) => i)
	for (const edge of all) {
		const { whole, shared } = lengths.get(rootOf(parent, edge.corner))
		const other = beside(edge)
		if (other && shared >= whole * JOINED_SHARE) {
			groupOf[rootOf(groupOf, edge.part)] = rootOf(groupOf, other.part)
		}
	}
	const groups = new Map()
	parts.forEach((_, i) => {
		const root = rootOf(groupOf, i)
		if (!groups.has(root)) {
			groups.set(root, [])
		}
		groups.get(root).push(i)
	})
	const corners = cornerOf.map((own) => new Map([...own].map(([v, corner]) => [v, placeAt(corner)])))
	return [...groups.values()].map((members) => ({
		members,
		mesh: members.length > 1 ? merge(members, parts, matrices, rims, corners) : null,
	}))
}
