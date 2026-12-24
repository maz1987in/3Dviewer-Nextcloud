/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which face of a CAD part each vertex of its mesh is on, for drawing the borders between
 * faces (edges/featureEdges.js).
 *
 * OCCT gives every face vertices of its own, so a face is known by its vertices however
 * the triangles are put in order afterwards (occtColours.js sorts them by colour).
 *
 * Kept beside the geometry rather than on its `userData`, which a GLB export would write.
 */

// geometry -> the face of each vertex
const faces = new WeakMap()

/**
 * @param {{brep_faces?: Array<{first: number, last: number}>, index?: {array: number[]}}} occMesh -
 *   A mesh as OCCT returns it
 * @param {number} vertices - How many vertices it has
 * @return {?Uint32Array} The number of the face each vertex is on, from 1; 0 for one on
 *   none. Null when OCCT named no faces
 */
export function faceOfVertices(occMesh, vertices) {
	const corners = occMesh.index?.array
	if (!occMesh.brep_faces?.length || !corners) {
		return null
	}
	const faceOf = new Uint32Array(vertices)
	occMesh.brep_faces.forEach(({ first, last }, face) => {
		const end = Math.min((last + 1) * 3, corners.length)
		for (let i = Math.max(first, 0) * 3; i < end; i++) {
			faceOf[corners[i]] = face + 1
		}
	})
	return faceOf
}

/**
 * @param {THREE.BufferGeometry} geometry - A part's mesh
 * @param {?Uint32Array} faceOf - faceOfVertices' result for it
 */
export function rememberFaces(geometry, faceOf) {
	if (faceOf) {
		faces.set(geometry, faceOf)
	}
}

/**
 * @param {THREE.BufferGeometry} geometry - Any mesh's geometry
 * @return {?Uint32Array} The face of each of its vertices; null for one that is not from OCCT
 */
export function facesOf(geometry) {
	return faces.get(geometry) ?? null
}
