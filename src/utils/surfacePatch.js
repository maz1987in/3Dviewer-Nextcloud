/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A few triangles of a model joined into a piece of surface: which of them meet at an edge,
 * and at what angle. A mesh keeps no record of either, and to work it out for all of a large
 * one takes longer than a click may; so a tool gathers what it needs, and joins only that.
 */

import { measureBounds, weldTolerance, weldVertices } from '../printCheck/meshWeld.js'

/** What the numbers of a normalized attribute are divided by, by the array that holds them */
const FULL = new Map([[Int8Array, 127], [Uint8Array, 255], [Int16Array, 32767], [Uint16Array, 65535]])

/**
 * How to read a mesh's corners straight from its arrays: a million calls of getX() take
 * several times as long.
 *
 * @param {THREE.Mesh} mesh - A mesh
 * @return {?{array: ArrayLike<number>, stride: number, offset: number, scale: number, index: ?ArrayLike<number>, start: number, end: number}}
 *   The numbers, three from `offset + stride * vertex`, each to be multiplied by `scale`;
 *   the vertices of its triangles, from `start` up to `end`, null when they are in order.
 *   Null when it is not drawn where its arrays say: bones and shape keys move it
 */
export function readerOf(mesh) {
	const { geometry } = mesh
	const position = geometry?.getAttribute('position')
	if (!position || mesh.isSkinnedMesh || mesh.isBatchedMesh || geometry.morphAttributes.position?.length) {
		return null
	}
	const data = position.isInterleavedBufferAttribute ? position.data : null
	const array = data ? data.array : position.array
	const full = position.normalized ? FULL.get(array.constructor) ?? 1 : 1
	const index = geometry.index?.array ?? null
	const { start, count } = geometry.drawRange
	return {
		array,
		stride: data ? data.stride : position.itemSize,
		offset: data ? position.offset : 0,
		scale: 1 / full,
		index,
		start,
		end: Math.min(index ? index.length : position.count, start + count),
	}
}

/**
 * Where each copy of a mesh is drawn: one, or as many as an instanced one has.
 *
 * @param {THREE.Mesh} mesh - A mesh
 * @return {THREE.Matrix4[]} Their world matrices
 */
export function placementsOf(mesh) {
	if (!mesh.isInstancedMesh) {
		return [mesh.matrixWorld]
	}
	return Array.from({ length: mesh.count }, (_, i) => {
		const matrix = mesh.matrixWorld.clone()
		mesh.getMatrixAt(i, matrix)
		return matrix.premultiply(mesh.matrixWorld)
	})
}

/**
 * Put a triangle's corners where they are drawn.
 *
 * @param {number[]} into - Nine numbers are added to it
 * @param {object} reader - readerOf the mesh
 * @param {number} t - Where the triangle begins, among the mesh's vertices
 * @param {ArrayLike<number>} m - The elements of the matrix it is drawn with
 */
function pushTriangle(into, reader, t, m) {
	const { array, stride, offset, scale, index } = reader
	for (let corner = 0; corner < 3; corner++) {
		const at = (index ? index[t + corner] : t + corner) * stride + offset
		const x = array[at] * scale
		const y = array[at + 1] * scale
		const z = array[at + 2] * scale
		into.push(
			m[0] * x + m[4] * y + m[8] * z + m[12],
			m[1] * x + m[5] * y + m[9] * z + m[13],
			m[2] * x + m[6] * y + m[10] * z + m[14],
		)
	}
}

/**
 * Go through a mesh's triangles one at a time, where they are drawn: for what is asked of so
 * many that there is no room to keep them.
 *
 * @param {object} reader - readerOf the mesh
 * @param {THREE.Matrix4} matrix - What it is drawn with
 * @param {function(number[]): void} visit - Given the nine numbers of each, in one array used
 *   again for the next
 */
export function eachTriangle(reader, matrix, visit) {
	const corners = []
	for (let t = reader.start; t + 2 < reader.end; t += 3) {
		corners.length = 0
		pushTriangle(corners, reader, t, matrix.elements)
		visit(corners)
	}
}

/**
 * Planes of the scene, for the numbers of a mesh not yet placed by its matrix: a triangle is
 * then tested as it is in the file, and only those wanted are placed.
 *
 * @param {number[][]} planes - The planes: ax + by + cz + d is at least 0 inside
 * @param {THREE.Matrix4} matrix - What the mesh is drawn with
 * @param {number} scale - What its numbers are to be multiplied by
 * @return {Float64Array} Four numbers for each
 */
export function planesBefore(planes, matrix, scale) {
	const m = matrix.elements
	return Float64Array.from(planes.flatMap(([a, b, c, d]) => [
		(a * m[0] + b * m[1] + c * m[2]) * scale,
		(a * m[4] + b * m[5] + c * m[6]) * scale,
		(a * m[8] + b * m[9] + c * m[10]) * scale,
		a * m[12] + b * m[13] + c * m[14] + d,
	]))
}

/**
 * Add to `corners` the triangles of a mesh that may reach between planes: all but those with
 * their three corners beyond the same one. A triangle with a corner between them is never
 * left out.
 *
 * @param {number[]} corners - Nine numbers are added for each, where it is drawn
 * @param {object} reader - readerOf the mesh
 * @param {Float64Array} planes - planesBefore the mesh's matrix
 * @param {ArrayLike<number>} matrix - The elements of the matrix
 * @param {number} most - How many triangles there is room for
 * @param {?number[]} [taken] - Where each added triangle begins is added to it
 * @return {boolean} Whether there was room for all of them
 */
export function gather(corners, reader, planes, matrix, most, taken = null) {
	const { array, stride, offset, index, start, end } = reader
	const planesEnd = planes.length
	for (let t = start; t + 2 < end; t += 3) {
		const p = (index ? index[t] : t) * stride + offset
		const q = (index ? index[t + 1] : t + 1) * stride + offset
		const r = (index ? index[t + 2] : t + 2) * stride + offset
		const px = array[p]
		const py = array[p + 1]
		const pz = array[p + 2]
		let k = 0
		for (; k < planesEnd; k += 4) {
			const a = planes[k]
			const b = planes[k + 1]
			const c = planes[k + 2]
			const d = planes[k + 3]
			// Most triangles end here, at the first plane or the second
			if (a * px + b * py + c * pz + d < 0
				&& a * array[q] + b * array[q + 1] + c * array[q + 2] + d < 0
				&& a * array[r] + b * array[r + 1] + c * array[r + 2] + d < 0) {
				break
			}
		}
		if (k === planesEnd) {
			if (corners.length >= most * 9) {
				return false
			}
			pushTriangle(corners, reader, t, matrix)
			taken?.push(t)
		}
	}
	return true
}

/**
 * @typedef {object} PatchEdge
 * @property {number} a - One end, as a joined vertex
 * @property {number} b - The other
 * @property {number[]} faces - The triangles that meet at it
 * @property {number[]} ways - For each, 1 where it goes from a to b and -1 where from b to a
 */

/**
 * @typedef {object} Patch
 * @property {Float64Array} positions - The triangles' corners, nine numbers each
 * @property {number} faces - How many triangles
 * @property {Float64Array} normals - Each triangle's normal, of length 1; 0 for one with no area
 * @property {Int32Array} ids - The joined vertex of each corner
 * @property {Float64Array} vertices - Where each joined vertex is
 * @property {Map<number, PatchEdge>} edges - The edges of the triangles that have an area
 */

/**
 * @param {ArrayLike<number>} corners - Triangles, nine numbers each
 * @return {Patch} What they are, joined
 */
export function joinTriangles(corners) {
	const positions = Float64Array.from(corners)
	const faces = positions.length / 9
	const bounds = measureBounds(positions)
	const { ids, count, representative } = weldVertices(positions, weldTolerance(bounds), bounds)
	const vertices = new Float64Array(count * 3)
	for (let id = 0; id < count; id++) {
		const from = representative[id] * 3
		vertices[id * 3] = positions[from]
		vertices[id * 3 + 1] = positions[from + 1]
		vertices[id * 3 + 2] = positions[from + 2]
	}
	const normals = new Float64Array(faces * 3)
	const edges = new Map()
	for (let f = 0; f < faces; f++) {
		const [a, b, c] = [ids[f * 3], ids[f * 3 + 1], ids[f * 3 + 2]]
		if (a === b || b === c || c === a || a < 0 || b < 0 || c < 0) {
			continue
		}
		const p = f * 9
		const ux = positions[p + 3] - positions[p]
		const uy = positions[p + 4] - positions[p + 1]
		const uz = positions[p + 5] - positions[p + 2]
		const vx = positions[p + 6] - positions[p]
		const vy = positions[p + 7] - positions[p + 1]
		const vz = positions[p + 8] - positions[p + 2]
		const nx = uy * vz - uz * vy
		const ny = uz * vx - ux * vz
		const nz = ux * vy - uy * vx
		const size = Math.sqrt(nx * nx + ny * ny + nz * nz)
		if (size === 0) {
			continue
		}
		normals.set([nx / size, ny / size, nz / size], f * 3)
		for (const [from, to] of [[a, b], [b, c], [c, a]]) {
			const key = from < to ? from * count + to : to * count + from
			const edge = edges.get(key)
			const way = from < to ? 1 : -1
			if (edge) {
				edge.faces.push(f)
				edge.ways.push(way)
			} else {
				edges.set(key, { a: Math.min(from, to), b: Math.max(from, to), faces: [f], ways: [way] })
			}
		}
	}
	return { positions, faces, normals, ids, vertices, edges }
}

/**
 * Whether the surface bends at an edge by more than an angle, or ends there. Triangles are
 * wound either way in many files, so two that run along their edge the same way are taken
 * as if one were turned over.
 *
 * @param {Patch} patch - The patch
 * @param {PatchEdge} edge - One of its edges
 * @param {number} cosine - The cosine of the angle
 * @return {boolean} Whether it does
 */
export function bendsAt(patch, edge, cosine) {
	const { normals } = patch
	const { faces, ways } = edge
	const between = (f, g) => normals[f * 3] * normals[g * 3] + normals[f * 3 + 1] * normals[g * 3 + 1] + normals[f * 3 + 2] * normals[g * 3 + 2]
	if (faces.length < 3) {
		return faces.length === 1 || between(faces[0], faces[1]) * -ways[0] * ways[1] < cosine
	}
	// Surfaces that touch, or one given twice: which side each faces says nothing
	return faces.some((f) => Math.abs(between(faces[0], f)) < cosine)
}
