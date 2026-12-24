/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which meshes of a model get edge lines, and whether there are few enough. Small, so the
 * viewer can ask before what draws the lines is loaded (modelEdges.js).
 */

import { isDrafting, isFlatDrawing } from '../drawings/drawing.js'
import { isHelperMesh } from '../utils/modelScaleUtils.js'
import { EDGE_LIMITS } from './limits.js'

/**
 * @param {?THREE.Object3D} root - A model
 * @return {THREE.Mesh[]} Its surfaces: none of a drawing's, nor the text and hatches lying in
 *   a model from a DXF, nor the box that stands for a splat
 */
export function outlinedMeshes(root) {
	const meshes = []
	if (!root || isFlatDrawing(root)) {
		return meshes
	}
	root.traverse((child) => {
		if (child.isMesh && !child.isBatchedMesh && child.geometry?.attributes?.position
			&& !isDrafting(child) && !isHelperMesh(child) && !child.userData?.tdvBoundsProxy) {
			meshes.push(child)
		}
	})
	return meshes
}

/**
 * @param {THREE.BufferGeometry} geometry - A mesh's geometry
 * @return {number} How many triangles it has
 */
export const trianglesOf = (geometry) => Math.floor((geometry.index ?? geometry.attributes.position).count / 3)

/**
 * @param {THREE.Mesh[]} meshes - A model's surfaces
 * @param {{triangles: number, meshes: number}} [limits] - The most it may have
 * @return {boolean} Whether its edges are drawn; a shape several meshes share counts once
 */
export function withinEdgeLimits(meshes, limits = EDGE_LIMITS) {
	let triangles = 0
	for (const geometry of new Set(meshes.map((mesh) => mesh.geometry))) {
		triangles += trianglesOf(geometry)
	}
	return meshes.length <= limits.meshes && triangles <= limits.triangles
}
