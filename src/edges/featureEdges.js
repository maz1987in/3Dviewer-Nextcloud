/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The lines a mesh is outlined with: the borders between a CAD part's faces, or, for a
 * mesh that names no faces, where its triangles meet at an angle; and where a surface ends.
 *
 * What three's EdgesGeometry finds, without its string per vertex, which takes seconds on
 * a large mesh. The lines are pairs of the mesh's own vertices, so they are drawn from its
 * positions and need no copy of them.
 *
 * Plain module, no DOM and no three.js: edges.worker.js runs it, and the page for a small mesh.
 */

import { measureBounds, weldTolerance, weldVertices } from '../printCheck/meshWeld.js'

/** Triangles meeting at more than this are two faces, in a mesh that does not name its faces. */
const SHARP_DEGREES = 30

// What is known of an edge, once a second triangle has it too; 0 while only one does
const FLAT = 1
const BORDER = 2

/**
 * The unit normal of each triangle that has one.
 *
 * @param {Float32Array} positions - xyz per vertex
 * @param {function(number): number} corner - The vertex at a corner
 * @param {number} triangles - How many there are
 * @return {Float32Array} xyz per triangle; zeros for one without an area
 */
function triangleNormals(positions, corner, triangles) {
	const normals = new Float32Array(triangles * 3)
	for (let t = 0; t < triangles; t++) {
		const a = corner(t * 3) * 3
		const b = corner(t * 3 + 1) * 3
		const c = corner(t * 3 + 2) * 3
		const ux = positions[b] - positions[a]
		const uy = positions[b + 1] - positions[a + 1]
		const uz = positions[b + 2] - positions[a + 2]
		const vx = positions[c] - positions[a]
		const vy = positions[c + 1] - positions[a + 1]
		const vz = positions[c + 2] - positions[a + 2]
		const x = uy * vz - uz * vy
		const y = uz * vx - ux * vz
		const z = ux * vy - uy * vx
		const length = Math.hypot(x, y, z)
		if (length > 0) {
			normals[t * 3] = x / length
			normals[t * 3 + 1] = y / length
			normals[t * 3 + 2] = z / length
		}
	}
	return normals
}

/**
 * @param {object} mesh - The mesh, in its own space
 * @param {Float32Array} mesh.positions - xyz per vertex
 * @param {?(Uint16Array|Uint32Array)} mesh.index - Three vertices per triangle; null for
 *   one triangle per three vertices
 * @param {?Uint32Array} [mesh.faceOf] - The face each vertex is on (loaders/brepFaces.js)
 * @return {Uint32Array} Two of the mesh's vertices for each line
 */
export function featureEdges({ positions, index, faceOf = null }) {
	const corner = index ? (i) => index[i] : (i) => i
	const triangles = Math.floor((index ? index.length : positions.length / 3) / 3)
	const bounds = measureBounds(positions)
	if (triangles === 0 || bounds.finite === 0) {
		return new Uint32Array(0)
	}
	// Vertices in one place are one: a format without an index repeats each, and so does
	// one that gives a face normals of its own
	const { ids, representative } = weldVertices(positions, weldTolerance(bounds), bounds)
	const normals = faceOf ? null : triangleNormals(positions, corner, triangles)
	const sharp = Math.cos(SHARP_DEGREES * Math.PI / 180)

	const most = triangles * 3
	let size = 16
	while (size < most * 1.5) { size *= 2 }
	const slots = new Int32Array(size).fill(-1)
	const low = new Int32Array(most)
	const high = new Int32Array(most)
	// The first triangle on the edge, and whether it runs along it from low to high
	const first = new Int32Array(most)
	const forward = new Uint8Array(most)
	const kind = new Uint8Array(most)
	let edges = 0

	/**
	 * @param {number} edge - An edge met before
	 * @param {number} t - Another triangle on it
	 * @param {boolean} runsForward - Whether this one runs from low to high too
	 * @return {boolean} Whether the two are of different faces
	 */
	const parts = (edge, t, runsForward) => {
		const other = first[edge]
		if (faceOf) {
			return faceOf[corner(t * 3)] !== faceOf[corner(other * 3)]
		}
		const dot = normals[t * 3] * normals[other * 3]
			+ normals[t * 3 + 1] * normals[other * 3 + 1]
			+ normals[t * 3 + 2] * normals[other * 3 + 2]
		// Neighbours run along their edge opposite ways; where they don't, one is inside out
		return (Boolean(forward[edge]) === runsForward ? -dot : dot) < sharp
	}

	for (let t = 0; t < triangles; t++) {
		const v = [ids[corner(t * 3)], ids[corner(t * 3 + 1)], ids[corner(t * 3 + 2)]]
		// One with no area, or a corner that is nowhere, has no edges to outline
		if (!(v[0] >= 0 && v[1] >= 0 && v[2] >= 0) || v[0] === v[1] || v[1] === v[2] || v[2] === v[0]) {
			continue
		}
		if (normals && normals[t * 3] === 0 && normals[t * 3 + 1] === 0 && normals[t * 3 + 2] === 0) {
			continue
		}
		for (let k = 0; k < 3; k++) {
			const from = v[k]
			const to = v[(k + 1) % 3]
			const lo = Math.min(from, to)
			const hi = Math.max(from, to)
			let h = (Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)) & (size - 1)
			while (slots[h] !== -1 && (low[slots[h]] !== lo || high[slots[h]] !== hi)) {
				h = (h + 1) & (size - 1)
			}
			const edge = slots[h]
			if (edge === -1) {
				slots[h] = edges
				low[edges] = lo
				high[edges] = hi
				first[edges] = t
				forward[edges] = from === lo ? 1 : 0
				edges++
			} else if (kind[edge] !== BORDER) {
				kind[edge] = parts(edge, t, from === lo) ? BORDER : FLAT
			}
		}
	}

	let count = 0
	for (let e = 0; e < edges; e++) {
		if (kind[e] !== FLAT) { count++ }
	}
	const lines = new Uint32Array(count * 2)
	let at = 0
	for (let e = 0; e < edges; e++) {
		if (kind[e] !== FLAT) {
			lines[at++] = representative[low[e]]
			lines[at++] = representative[high[e]]
		}
	}
	return lines
}
