/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The corner or edge of a surface that a click means. A person measures from corner to
 * corner and clicks a few pixels beside each. Most vertices of a mesh are no corners: flat
 * faces and cylinders are cut into triangles wherever the program that wrote them liked. So
 * an edge is where the surface bends or ends, and a corner where edges meet or turn.
 *
 * One pass over the triangles keeps the few that reach into the pixels round the pointer.
 * Whatever hides a corner within reach is among them too, so that is found there as well.
 */

import * as THREE from 'three'
import { cutPlanes, keptByCut } from './cutPlanes.js'
import { bendsAt, gather, joinTriangles, placementsOf, planesBefore, readerOf } from './surfacePatch.js'

/** How near a corner and an edge a click means it, in CSS px: a finger is less exact */
export const MOUSE_REACH = { corner: 10, edge: 6 }
export const TOUCH_REACH = { corner: 16, edge: 10 }

/** What an edge bends by at least, and a corner turns: more than the sides of a round hole do */
const BEND = Math.cos(35 * Math.PI / 180)

/** What a rim bends by at least: a chamfer may lean little, and a circle tells a rim from a side */
export const RIM_BEND = Math.cos(20 * Math.PI / 180)

/** More triangles than this within reach are finer than a pointer tells apart */
const MOST_TRIANGLES = 6000

/** How much nearer than a point something must be to hide it, as a part of the distance */
const IN_FRONT = 2e-4

/**
 * The four planes round the pointer, a little pyramid from the camera: ax + by + cz + d is
 * at least 0 inside.
 *
 * @param {THREE.Matrix4} seen - From the scene to the picture
 * @param {object} pointer - Where the pointer is, x and y from -1 to 1
 * @param {number} dx - The reach across, in the same measure
 * @param {number} dy - And up
 * @return {number[][]} The planes
 */
function planesRound({ elements: e }, pointer, dx, dy) {
	const row = (k) => [e[k], e[k + 4], e[k + 8], e[k + 12]]
	const [x, y, , w] = [row(0), row(1), row(2), row(3)]
	return [
		x.map((value, i) => value - (pointer.x - dx) * w[i]),
		x.map((value, i) => (pointer.x + dx) * w[i] - value),
		y.map((value, i) => value - (pointer.y - dy) * w[i]),
		y.map((value, i) => (pointer.y + dy) * w[i] - value),
	]
}

/**
 * @param {THREE.Mesh} mesh - A mesh
 * @param {Float64Array} planes - The planes, for its own numbers
 * @param {number} scale - What those are to be multiplied by
 * @return {boolean} Whether none of it is between the planes, by the ball round it
 */
function outside(mesh, planes, scale) {
	const { geometry } = mesh
	if (!geometry.boundingSphere) {
		geometry.computeBoundingSphere()
	}
	const { center: { x, y, z }, radius } = geometry.boundingSphere
	for (let k = 0; k < 16; k += 4) {
		const [a, b, c] = [planes[k] / scale, planes[k + 1] / scale, planes[k + 2] / scale]
		if (a * x + b * y + c * z + planes[k + 3] < -radius * Math.sqrt(a * a + b * b + c * c)) {
			return true
		}
	}
	return false
}

/**
 * Which way round a mesh's triangles are drawn: 1 or -1 where only those facing the viewer
 * or facing away are, 0 where both.
 *
 * @param {THREE.Mesh} mesh - A mesh
 * @param {THREE.Matrix4} matrix - What it is drawn with
 * @return {number} The side
 */
function sideOf(mesh, matrix) {
	const { material } = mesh
	const side = Array.isArray(material) ? THREE.DoubleSide : material.side
	if (side === THREE.DoubleSide) {
		return 0
	}
	return (side === THREE.BackSide ? -1 : 1) * Math.sign(matrix.determinant())
}

/**
 * What the pointer is over, joined into one piece of surface.
 *
 * @param {THREE.Mesh[]} meshes - The surfaces drawn
 * @param {number[][]} planes - From planesRound
 * @return {?{patch: object, sides: number[], taken: number[], from: object[]}} The patch, and
 *   for each triangle the side it is drawn from, where it begins in its mesh, and that mesh
 *   with its matrix; null for none, too many, or a mesh drawn elsewhere than its vertices say
 */
function patchUnder(meshes, planes) {
	const corners = []
	const sides = []
	const taken = []
	const from = []
	for (const mesh of meshes) {
		const reader = readerOf(mesh)
		for (const matrix of placementsOf(mesh)) {
			const scale = reader?.scale ?? 1
			const own = planesBefore(planes, matrix, scale)
			if (outside(mesh, own, scale)) {
				continue
			}
			if (!reader || !gather(corners, reader, own, matrix.elements, MOST_TRIANGLES, taken)) {
				return null
			}
			const side = sideOf(mesh, matrix)
			while (sides.length < corners.length / 9) {
				sides.push(side)
				from.push({ mesh, matrix })
			}
		}
	}
	return corners.length ? { patch: joinTriangles(corners), sides, taken, from } : null
}

/**
 * Whether a triangle is between the viewer and a point.
 *
 * @param {Float64Array} p - The triangles
 * @param {number} f - Which
 * @param {THREE.Vector3} from - Where the point is looked at from
 * @param {THREE.Vector3} to - The point
 * @param {number} side - The side it is drawn from
 * @param {THREE.Vector3} at - Set to where it is met
 * @return {boolean} Whether it is
 */
function hides(p, f, from, to, side, at) {
	const o = f * 9
	const e1x = p[o + 3] - p[o]
	const e1y = p[o + 4] - p[o + 1]
	const e1z = p[o + 5] - p[o + 2]
	const e2x = p[o + 6] - p[o]
	const e2y = p[o + 7] - p[o + 1]
	const e2z = p[o + 8] - p[o + 2]
	const dx = to.x - from.x
	const dy = to.y - from.y
	const dz = to.z - from.z
	const hx = dy * e2z - dz * e2y
	const hy = dz * e2x - dx * e2z
	const hz = dx * e2y - dy * e2x
	// Above 0 when it faces the viewer
	const det = e1x * hx + e1y * hy + e1z * hz
	if (det === 0 || det * side < 0) {
		return false
	}
	const sx = from.x - p[o]
	const sy = from.y - p[o + 1]
	const sz = from.z - p[o + 2]
	const u = (sx * hx + sy * hy + sz * hz) / det
	if (u < 0 || u > 1) {
		return false
	}
	const qx = sy * e1z - sz * e1y
	const qy = sz * e1x - sx * e1z
	const qz = sx * e1y - sy * e1x
	const v = (dx * qx + dy * qy + dz * qz) / det
	if (v < 0 || u + v > 1) {
		return false
	}
	const t = (e2x * qx + e2y * qy + e2z * qz) / det
	at.lerpVectors(from, to, t)
	return t > 0 && t < 1 - IN_FRONT
}

/**
 * The corners among a patch's vertices: where three edges meet, or two turn.
 *
 * @param {object} patch - The patch
 * @param {object[]} edges - Those it bends or ends at
 * @return {number[]} The vertices
 */
function cornersOf(patch, edges) {
	const { vertices } = patch
	const meeting = new Map()
	for (const { a, b } of edges) {
		for (const [end, other] of [[a, b], [b, a]]) {
			const way = [0, 1, 2].map((i) => vertices[other * 3 + i] - vertices[end * 3 + i])
			const size = Math.hypot(...way)
			meeting.set(end, [...meeting.get(end) ?? [], way.map((value) => value / size)])
		}
	}
	return [...meeting].filter(([, ways]) => ways.length > 2
		|| (ways.length === 2 && ways[0].reduce((sum, value, i) => sum + value * ways[1][i], 0) > -BEND)).map(([vertex]) => vertex)
}

/**
 * How the surfaces round the pointer are seen: which points are within reach, and which of
 * those are not hidden.
 *
 * @param {THREE.Mesh[]} meshes - The surfaces drawn
 * @param {object} view - How they are seen, as for snapOnSurfaces
 * @param {number} reach - How far round the pointer to look, in CSS px
 * @return {object} `found` as patchUnder gives it; `nearest(list, most)`, those of a list with
 *   a `point` seen within so many px, nearest first; and `visible(point, touches)`, whether
 *   nothing hides a point, given which triangles it is on
 */
function lookRound(meshes, view, reach) {
	const { camera, pointer, width, height } = view
	const seen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
	const projected = new THREE.Vector3()
	// How far from the pointer a point is seen, in px; Infinity for one out of the picture's depth
	const away = (point) => {
		const depth = seen.elements[3] * point.x + seen.elements[7] * point.y + seen.elements[11] * point.z + seen.elements[15]
		projected.copy(point).applyMatrix4(seen)
		return depth <= 0 || Math.abs(projected.z) > 1
			? Infinity
			: Math.hypot((projected.x - pointer.x) * width, (projected.y - pointer.y) * height) / 2
	}
	const nearest = (list, most) => list.map((entry) => ({ ...entry, away: away(entry.point) }))
		.filter((entry) => entry.away <= most)
		.sort((one, other) => one.away - other.away)

	const found = patchUnder(meshes, planesRound(seen, pointer, 2 * reach / width, 2 * reach / height))
	const planes = cutPlanes()
	const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)
	const forward = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2).negate()
	const from = new THREE.Vector3()
	const met = new THREE.Vector3()
	const visible = (point, touches) => {
		if (planes.length && !keptByCut(point, planes)) {
			return false
		}
		from.copy(eye)
		if (camera.isOrthographicCamera) {
			from.copy(point).addScaledVector(forward, -forward.dot(met.subVectors(point, eye)))
		}
		for (let f = 0; f < found.patch.faces; f++) {
			if (hides(found.patch.positions, f, from, point, found.sides[f], met) && !touches(f) && (!planes.length || keptByCut(met, planes))) {
				return false
			}
		}
		return true
	}
	return { found, nearest, visible }
}

const vertexAt = (patch, id) => new THREE.Vector3().fromArray(patch.vertices, id * 3)

// The edges a patch bends or ends at
const bentEdges = (patch, bend = BEND) => [...patch.edges.values()].filter((edge) => bendsAt(patch, edge, bend))

/**
 * The nearest edges that can be seen.
 *
 * @param {object} look - From lookRound
 * @param {object[]} edges - The edges to choose from
 * @param {object} view - How they are seen
 * @param {number} reach - How near counts, in CSS px
 * @param {number} most - How many are wanted
 * @return {Array<{point: THREE.Vector3, edge: object}>} The place on each nearest the pointer,
 *   and the edge, nearest first
 */
function nearestEdges(look, edges, view, reach, most) {
	const { patch } = look.found
	const raycaster = new THREE.Raycaster()
	raycaster.setFromCamera(view.pointer, view.camera)
	const seen = []
	for (const { point, edge } of look.nearest(edges.map((edge) => {
		const point = new THREE.Vector3()
		raycaster.ray.distanceSqToSegment(vertexAt(patch, edge.a), vertexAt(patch, edge.b), null, point)
		return { point, edge }
	}), reach)) {
		if (seen.length === most) {
			break
		}
		if (look.visible(point, (f) => edge.faces.includes(f))) {
			seen.push({ point, edge })
		}
	}
	return seen
}

/**
 * The corner, edge or centre a click means.
 *
 * @param {THREE.Mesh[]} meshes - The surfaces drawn
 * @param {object} view - How they are seen
 * @param {THREE.Camera} view.camera - The camera
 * @param {THREE.Vector2} view.pointer - Where the pointer is, x and y from -1 to 1
 * @param {number} view.width - The picture's width, in CSS px
 * @param {number} view.height - Its height
 * @param {object} [options] - Options
 * @param {{corner: number, edge: number}} [options.reach] - How near counts, in CSS px
 * @param {THREE.Vector3[]} [options.centres] - Points to reach as corners are, marked over the model
 * @return {?{point: THREE.Vector3, kind: 'corner'|'edge'|'centre'}} The nearest corner or
 *   centre within reach, or else the nearest edge; null when there is none
 */
export function snapOnSurfaces(meshes, view, { reach = MOUSE_REACH, centres = [] } = {}) {
	const look = lookRound(meshes, view, reach.corner)
	const [marked] = look.nearest(centres.map((point) => ({ point: point.clone() })), reach.corner)
	const patch = look.found?.patch
	const edges = patch ? bentEdges(patch) : []
	const corner = patch && look.nearest(cornersOf(patch, edges).map((id) => ({ id, point: vertexAt(patch, id) })), marked?.away ?? reach.corner)
		.find(({ point, id }) => look.visible(point, (f) => patch.ids[f * 3] === id || patch.ids[f * 3 + 1] === id || patch.ids[f * 3 + 2] === id))
	if (corner) {
		return { point: corner.point, kind: 'corner' }
	}
	if (marked) {
		return { point: marked.point, kind: 'centre' }
	}
	const [edge] = patch ? nearestEdges(look, edges, view, reach.edge, 1) : []
	return edge ? { point: edge.point, kind: 'edge' } : null
}

/**
 * The edges a click is on, and where each is in its mesh, to be followed from there.
 *
 * @param {THREE.Mesh[]} meshes - The surfaces drawn
 * @param {object} view - How they are seen, as for snapOnSurfaces
 * @param {number} reach - How near counts, in CSS px
 * @param {object} [options] - Options
 * @param {number} [options.most] - How many are wanted
 * @param {number} [options.bend] - The cosine of what they bend by at least
 * @return {Array<{mesh: THREE.Mesh, matrix: THREE.Matrix4, at: number, ends: number[], points: THREE.Vector3[], normals: THREE.Vector3[]}>}
 *   The nearest first. For each its mesh and what that is drawn with; where one of its
 *   triangles begins, among the mesh's vertices; which two corners of that it runs between, and
 *   where those are; and which way each triangle at it faces
 */
export function edgesUnder(meshes, view, reach, { most = 1, bend = BEND } = {}) {
	const look = lookRound(meshes, view, reach)
	if (!look.found) {
		return []
	}
	const { patch, taken, from } = look.found
	return nearestEdges(look, bentEdges(patch, bend), view, reach, most).map(({ edge: { a, b, faces } }) => {
		const [face] = faces
		const corners = [0, 1, 2].map((corner) => patch.ids[face * 3 + corner])
		return {
			...from[face],
			at: taken[face],
			ends: [corners.indexOf(a), corners.indexOf(b)],
			points: [vertexAt(patch, a), vertexAt(patch, b)],
			normals: faces.map((f) => new THREE.Vector3().fromArray(patch.normals, f * 3)),
		}
	})
}
