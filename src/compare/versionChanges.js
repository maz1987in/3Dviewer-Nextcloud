/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What changed between two versions of a model.
 *
 * For every vertex of the open version: the distance to the nearest point of the earlier
 * version's surface, positive where the vertex stands outside that surface (material was
 * added there) and negative where it is inside (material was taken away). The earlier
 * surface is held in a bounding volume hierarchy (three-mesh-bvh), so each vertex costs a
 * few microseconds and a model of a million vertices takes seconds. This runs in the
 * print-check worker, the one place three-mesh-bvh is loaded.
 *
 * The faces are measured between their vertices too (compare/fineCut.js), and the earlier
 * surface against the open one the same way: a CAD part's vertices can all lie on its earlier
 * faces when a hole is drilled through them, and a boss or a part taken away has left nothing
 * on the open one to measure. What of the earlier surface is off the open one comes back to be
 * drawn where it was.
 *
 * Which side a vertex is on comes from the earlier surface's facing at the nearest point:
 * the triangle's own normal inside a triangle, and on an edge or a corner the angle-weighted
 * normals of its corners, blended there. A face's own normal alone would give the wrong
 * side next to a corner, where the nearest point is the corner and any of the faces
 * around it may be the one returned.
 */

import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { measureBounds, weldTolerance, weldVertices } from '../printCheck/meshWeld.js'
import { chosenTolerance, colourRange } from './cloudChanges.js'
import { EXTRA_POINTS, measureFinely } from './fineCut.js'

// Changes smaller than this share of the model's diagonal are not shown: two exports of the
// same CAD model differ by about that much where curves are cut into triangles
const TOLERANCE_SHARE_OF_DIAGONAL = 5e-4
// And never smaller than this, in millimetres: a hundredth of a millimetre is below what
// any printer or machine makes
const TOLERANCE_FLOOR_MM = 0.01
// Within this share of a triangle's edge from its border, the nearest point counts as on
// the edge or the corner
const ON_BORDER = 1e-4

/**
 * How large a change has to be to be shown.
 *
 * @param {number} diagonal - The model's diagonal, in scene units
 * @param {number} millimetresPerUnit - Millimetres in one scene unit; 0 or less when not known
 * @return {number} The tolerance, in scene units
 */
export function changeTolerance(diagonal, millimetresPerUnit) {
	const unit = millimetresPerUnit > 0 && Number.isFinite(millimetresPerUnit) ? millimetresPerUnit : 1
	return Math.max(diagonal * TOLERANCE_SHARE_OF_DIAGONAL, TOLERANCE_FLOOR_MM / unit)
}

/**
 * The parts as one geometry.
 *
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} parts - Geometry per part
 * @return {{positions: Float32Array, index: Uint32Array}} Every triangle, indexed
 */
function merge(parts) {
	let vertices = 0
	let corners = 0
	for (const part of parts) {
		const count = Math.floor(part.positions.length / 3)
		vertices += count
		corners += part.index ? part.index.length - (part.index.length % 3) : count - (count % 3)
	}
	const positions = new Float32Array(vertices * 3)
	const index = new Uint32Array(corners)
	let v = 0
	let c = 0
	for (const part of parts) {
		const count = Math.floor(part.positions.length / 3)
		positions.set(part.positions.subarray(0, count * 3), v * 3)
		const used = part.index ? part.index.length - (part.index.length % 3) : count - (count % 3)
		for (let i = 0; i < used; i++) {
			index[c++] = v + (part.index ? part.index[i] : i)
		}
		v += count
	}
	return { positions, index }
}

/**
 * The angle-weighted normal at each joined vertex: the normals of the triangles around it,
 * each weighted by the triangle's angle at that corner.
 *
 * @param {Float32Array} positions - xyz per vertex
 * @param {Uint32Array} index - Three vertices per triangle
 * @param {Int32Array} ids - The joined vertex each vertex became
 * @param {number} count - How many joined vertices there are
 * @return {Float32Array} xyz per joined vertex, of unit length where there is one
 */
function cornerNormals(positions, index, ids, count) {
	const normals = new Float32Array(count * 3)
	const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
	const u = new THREE.Vector3()
	const w = new THREE.Vector3()
	const face = new THREE.Vector3()
	for (let t = 0; t < index.length; t += 3) {
		for (let k = 0; k < 3; k++) {
			p[k].fromArray(positions, index[t + k] * 3)
		}
		face.crossVectors(u.subVectors(p[1], p[0]), w.subVectors(p[2], p[0]))
		const length = face.length()
		if (!(length > 0) || !Number.isFinite(length)) {
			continue
		}
		face.divideScalar(length)
		for (let k = 0; k < 3; k++) {
			const id = ids[index[t + k]]
			if (id < 0) {
				continue
			}
			u.subVectors(p[(k + 1) % 3], p[k])
			w.subVectors(p[(k + 2) % 3], p[k])
			const angle = u.angleTo(w)
			if (Number.isFinite(angle)) {
				normals[id * 3] += face.x * angle
				normals[id * 3 + 1] += face.y * angle
				normals[id * 3 + 2] += face.z * angle
			}
		}
	}
	for (let id = 0; id < count; id++) {
		const length = Math.hypot(normals[id * 3], normals[id * 3 + 1], normals[id * 3 + 2])
		if (length > 0) {
			normals[id * 3] /= length
			normals[id * 3 + 1] /= length
			normals[id * 3 + 2] /= length
		}
	}
	return normals
}

/**
 * A surface to measure against: the parts as one, in a bounding volume hierarchy.
 *
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} parts - Its parts
 * @return {?{signedDistance: function(number, number, number): number, diagonal: number}} How
 *   far a point is from it, positive outside it and negative inside, Infinity where it has
 *   no nearest point; and its diagonal. Null when it has no triangles.
 */
function surfaceOf(parts) {
	const merged = merge(parts)
	if (merged.index.length === 0) {
		return null
	}

	// Corners shared by several faces, and the same corner written once per face in an STL,
	// are joined so each has one normal
	const bounds = measureBounds(merged.positions)
	const weld = weldVertices(merged.positions, weldTolerance(bounds), bounds)
	const normals = cornerNormals(merged.positions, merged.index, weld.ids, weld.count)

	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(merged.positions, 3))
	// MeshBVH reorders the index it is given, so triangles are read from it afterwards
	geometry.setIndex(new THREE.BufferAttribute(merged.index, 1))
	const bvh = new MeshBVH(geometry)
	const index = geometry.index.array

	const point = new THREE.Vector3()
	const hit = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 }
	const triangle = new THREE.Triangle()
	const bary = new THREE.Vector3()
	const facing = new THREE.Vector3()
	const away = new THREE.Vector3()

	/**
	 * @param {number} x - x of the point
	 * @param {number} y - y of the point
	 * @param {number} z - z of the point
	 * @return {number} Its signed distance to the surface
	 */
	const signedDistance = (x, y, z) => {
		point.set(x, y, z)
		if (!bvh.closestPointToPoint(point, hit)) {
			return Infinity
		}
		if (hit.distance === 0) {
			return 0
		}
		const t = hit.faceIndex * 3
		triangle.a.fromArray(merged.positions, index[t] * 3)
		triangle.b.fromArray(merged.positions, index[t + 1] * 3)
		triangle.c.fromArray(merged.positions, index[t + 2] * 3)
		triangle.getBarycoord(hit.point, bary)
		const inside = bary.x > ON_BORDER && bary.y > ON_BORDER && bary.z > ON_BORDER
		if (inside) {
			triangle.getNormal(facing)
		} else {
			// On an edge or a corner: the corners' normals, blended at the nearest point
			facing.set(0, 0, 0)
			const weights = [bary.x, bary.y, bary.z]
			for (let k = 0; k < 3; k++) {
				const id = weld.ids[index[t + k]]
				if (id >= 0) {
					facing.x += normals[id * 3] * weights[k]
					facing.y += normals[id * 3 + 1] * weights[k]
					facing.z += normals[id * 3 + 2] * weights[k]
				}
			}
			if (facing.lengthSq() === 0) {
				triangle.getNormal(facing)
			}
		}
		away.subVectors(point, hit.point)
		return away.dot(facing) < 0 ? -hit.distance : hit.distance
	}

	const diagonal = Math.hypot(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1], bounds.max[2] - bounds.min[2])
	return { signedDistance, diagonal }
}

/**
 * The pieces of a surface that are off the other one, as one geometry.
 *
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} parts - Its parts
 * @param {Array<{positions: Float32Array, distance: Float32Array, cut: ?object}>} measured - Them,
 *   from measureFinely
 * @param {number} tolerance - A piece is off it with a corner further than this
 * @return {?{positions: Float32Array, index: Uint32Array, change: Float32Array}} Those pieces,
 *   with the change at each vertex as the open version has it: negative outside the open
 *   surface, where material was taken away. Null when there are none
 */
function piecesOff(parts, measured, tolerance) {
	const kept = []
	let vertices = 0
	let corners = 0
	measured.forEach(({ positions, distance, cut }, p) => {
		const index = cut?.index ?? parts[p].index
		const numbers = new Int32Array(distance.length).fill(-1)
		const faces = []
		let count = 0
		const total = index ? index.length : distance.length
		for (let i = 0; i + 2 < total; i += 3) {
			const face = [0, 1, 2].map((k) => (index ? index[i + k] : i + k))
			if (face.some((v) => Math.abs(distance[v]) > tolerance)) {
				for (const v of face) {
					if (numbers[v] < 0) {
						numbers[v] = count++
					}
					faces.push(numbers[v])
				}
			}
		}
		kept.push({ positions, distance, numbers, faces, count })
		vertices += count
		corners += faces.length
	})
	if (corners === 0) {
		return null
	}
	const positions = new Float32Array(vertices * 3)
	const change = new Float32Array(vertices)
	const index = new Uint32Array(corners)
	let before = 0
	let c = 0
	for (const part of kept) {
		part.numbers.forEach((number, v) => {
			if (number >= 0) {
				positions.set(part.positions.subarray(v * 3, v * 3 + 3), (before + number) * 3)
				change[before + number] = -part.distance[v]
			}
		})
		for (const number of part.faces) {
			index[c++] = before + number
		}
		before += part.count
	}
	return { positions, index, change }
}

/**
 * Measure what changed between the open version and the earlier one.
 *
 * Both are given in the same space, placed as the Overlay places them, so a part that did
 * not change lies on its earlier self.
 *
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} current - The
 *   open version's parts
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} earlier - The
 *   earlier version's parts, measured against as one surface
 * @param {object} [options] - Options
 * @param {?number} [options.tolerance] - The smallest change that counts, in the parts' units;
 *   none for the open version's own, at a millimetre a unit
 * @param {function(number, number): void} [options.onProgress] - Called as `(done, total)` in
 *   points, at most every 2% of the work
 * @return {{distance: Float32Array[], cut: Array<?object>, gone: ?object, largestAdded: number, largestRemoved: number}}
 *   Per part of `current`, a signed distance in its units (Infinity when there is no earlier
 *   surface) for each vertex and then for each it was cut at, and how it was cut
 *   (compare/fineCut.js), null where it was not; the pieces of the earlier surface that are off
 *   the open one (piecesOff); and the furthest either surface is outside and inside the other,
 *   both 0 or more
 */
export function measureChanges(current, earlier, { tolerance = null, onProgress = null } = {}) {
	const verticesOf = (parts) => parts.reduce((sum, part) => sum + Math.floor(part.positions.length / 3), 0)
	const open = surfaceOf(current)
	const before = surfaceOf(earlier)
	const nowhere = { signedDistance: () => Infinity, diagonal: 0 }
	const smallest = tolerance ?? changeTolerance(open?.diagonal ?? 0, 1)

	const total = verticesOf(current) + verticesOf(earlier) + 2 * EXTRA_POINTS
	const step = Math.max(1, Math.floor(total / 50))
	let done = 0
	let told = 0
	const tell = (points) => {
		done = points
		if (onProgress && (done - told >= step || done === total)) {
			told = done
			onProgress(done, total)
		}
	}
	const onPoint = () => tell(Math.min(done + 1, total - 1))

	// With nothing to measure against, there is no change to look for between the vertices
	const measured = measureFinely(current, (before ?? nowhere).signedDistance, { diagonal: before ? open?.diagonal ?? 0 : 0, tolerance: smallest, onPoint })
	tell(Math.min(verticesOf(current) + EXTRA_POINTS, total - 1))
	const measuredBefore = measureFinely(earlier, (open ?? nowhere).signedDistance, { diagonal: open ? before?.diagonal ?? 0 : 0, tolerance: smallest, onPoint })
	tell(total)

	let largestAdded = 0
	let largestRemoved = 0
	for (const { distance } of measured) {
		for (const value of distance) {
			largestAdded = Math.max(largestAdded, value)
			largestRemoved = Math.max(largestRemoved, -value)
		}
	}
	for (const { distance } of measuredBefore) {
		for (const value of distance) {
			largestAdded = Math.max(largestAdded, -value)
			largestRemoved = Math.max(largestRemoved, value)
		}
	}
	return {
		distance: measured.map((part) => part.distance),
		cut: measured.map((part) => part.cut),
		gone: piecesOff(earlier, measuredBefore, smallest),
		largestAdded,
		largestRemoved,
	}
}

/**
 * Measure how far each point of a scan is from a mesh's surface, both given in the same space,
 * placed as the Overlay places them. Only the points further than the tolerance are returned,
 * as added and removed, in the shape compare/cloudChanges.measureCloudChanges returns, so the
 * same overlay draws them.
 *
 * The tolerance is the mesh's (changeTolerance of its diagonal): the design is what is
 * measured against, and a scan's own extent (the bench it was scanned on) would move it.
 *
 * @param {Float32Array} points - xyz per point of the scan
 * @param {Array<{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}>} surfaces - The
 *   mesh's parts, measured against as one surface
 * @param {object} [options] - Options
 * @param {number} [options.millimetresPerUnit] - Millimetres in one unit of the positions
 * @param {?number} [options.toleranceMm] - The smallest change coloured, chosen, in
 *   millimetres; none for the mesh's
 * @param {?number} [options.farMm] - Points further than this from the surface, in
 *   millimetres, are left out and counted; none leaves none out
 * @param {number} [options.sign] - 1 when the scan is the open model, -1 when the mesh is: a
 *   change is positive where the open model has material the compared one does not
 * @param {function(number, number): void} [options.onProgress] - Called as `(done, total)` in
 *   points, at most every 2% of the work
 * @return {{tolerance: number, range: number, largestAdded: number, largestRemoved: number,
 *   leftOut: number, added: {positions: Float32Array, change: Float32Array},
 *   removed: {positions: Float32Array, change: Float32Array}, far: {positions: Float32Array}}}
 *   In the positions' units, as
 *   measureCloudChanges gives them; Infinity for every point when the mesh has no triangles
 */
export function measureSurfaceChanges(points, surfaces, { millimetresPerUnit = 1, toleranceMm = null, farMm = null, sign = 1, onProgress = null } = {}) {
	const count = Math.floor(points.length / 3)
	const surface = surfaceOf(surfaces)
	const tolerance = chosenTolerance(toleranceMm, millimetresPerUnit) ?? changeTolerance(surface?.diagonal ?? 0, millimetresPerUnit)
	// Points further than this from the surface are left out: the bench, a hand
	const far = chosenTolerance(farMm, millimetresPerUnit)
	const change = new Float32Array(count)
	const step = Math.max(1, Math.floor(count / 50))
	let added = 0
	let removed = 0
	let leftOut = 0
	// Which points were left out, to be drawn grey
	const isFar = far === null ? null : new Uint8Array(count)
	let largestAdded = 0
	let largestRemoved = 0
	for (let i = 0; i < count; i++) {
		change[i] = sign * (surface ? surface.signedDistance(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]) : Infinity)
		if (far !== null && Math.abs(change[i]) > far) {
			// Not coloured, and nothing to the largest changes or the colours' range
			leftOut++
			isFar[i] = 1
			change[i] = 0
		}
		// Read back as stored, so a change at the tolerance is sorted here as it is below
		const value = change[i]
		if (value > tolerance) {
			added++
			largestAdded = Math.max(largestAdded, value)
		} else if (-value > tolerance) {
			removed++
			largestRemoved = Math.max(largestRemoved, -value)
		}
		if (onProgress && ((i + 1) % step === 0 || i + 1 === count)) {
			onProgress(i + 1, count)
		}
	}

	const result = {
		tolerance,
		largestAdded,
		largestRemoved,
		leftOut,
		added: { positions: new Float32Array(added * 3), change: new Float32Array(added) },
		removed: { positions: new Float32Array(removed * 3), change: new Float32Array(removed) },
		far: { positions: new Float32Array(leftOut * 3) },
	}
	let a = 0
	let r = 0
	let f = 0
	for (let i = 0; i < count; i++) {
		if (isFar?.[i]) {
			result.far.positions.set(points.subarray(i * 3, i * 3 + 3), f++ * 3)
			continue
		}
		const value = change[i]
		const side = value > tolerance ? result.added : (-value > tolerance ? result.removed : null)
		if (side) {
			const k = side === result.added ? a++ : r++
			side.positions[k * 3] = points[i * 3]
			side.positions[k * 3 + 1] = points[i * 3 + 1]
			side.positions[k * 3 + 2] = points[i * 3 + 2]
			side.change[k] = value
		}
	}
	result.range = colourRange(result.added.change, result.removed.change, tolerance)
	return result
}
