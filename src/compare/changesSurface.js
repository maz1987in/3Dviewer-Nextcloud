/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * How Compare's "Changes" between two meshes is drawn where the model's own triangles do not
 * do: a part cut finer (compare/fineCut.js), and what of the earlier version is no longer there.
 */

import * as THREE from 'three'
import { placeOf } from '../utils/drawnMeshes.js'

/**
 * Faces as a mesh has them, from faces that point out where they were measured: in a place
 * that mirrors the mesh the two are opposite, as three.js draws its other side there.
 *
 * @param {Uint32Array} index - Three vertices per face, pointing out where they were measured
 * @param {THREE.Matrix4} place - From the mesh's own space to there
 * @return {THREE.BufferAttribute} The mesh's index
 */
function ownFaces(index, place) {
	if (place.determinant() >= 0) {
		return new THREE.BufferAttribute(index, 1)
	}
	const turned = index.slice()
	for (let i = 0; i < turned.length; i += 3) {
		turned[i + 1] = index[i + 2]
		turned[i + 2] = index[i + 1]
	}
	return new THREE.BufferAttribute(turned, 1)
}

/**
 * A part's geometry, cut as the worker cut it to measure it.
 *
 * @param {import('../utils/drawnMeshes.js').DrawnPart} part - The part, left as it is
 * @param {{parents: Uint32Array, index: Uint32Array}} cut - From compare/fineCut.js
 * @return {{position: THREE.BufferAttribute, index: THREE.BufferAttribute}} Its vertices, in the
 *   part's own space, then the new ones, each halfway between its parents; and the pieces
 */
export function cutGeometry(part, cut) {
	const own = part.geometry.attributes.position
	const positions = new Float32Array((own.count + cut.parents.length / 2) * 3)
	const vertex = new THREE.Vector3()
	for (let v = 0; v < own.count; v++) {
		vertex.fromBufferAttribute(own, v).toArray(positions, v * 3)
	}
	for (let i = 0, at = own.count * 3; i < cut.parents.length; i += 2) {
		for (let k = 0; k < 3; k++) {
			positions[at++] = (positions[cut.parents[i] * 3 + k] + positions[cut.parents[i + 1] * 3 + k]) / 2
		}
	}
	return { position: new THREE.BufferAttribute(positions, 3), index: ownFaces(cut.index, placeOf(part)) }
}

/**
 * Which piece of a triangle a point on it is in.
 *
 * @param {THREE.BufferAttribute} position - From cutGeometry
 * @param {{index: Uint32Array, starts: Uint32Array}} cut - From compare/fineCut.js
 * @param {number} face - The part's own triangle
 * @param {THREE.Vector3} point - The point, in the part's own space
 * @return {number[]} The piece's three vertices: the one it is furthest inside of
 */
export function pieceAt(position, cut, face, point) {
	const [a, b, c, weights] = [0, 1, 2, 3].map(() => new THREE.Vector3())
	let best = cut.starts[face]
	let depth = -Infinity
	for (let piece = best; piece < cut.starts[face + 1] && depth < 0; piece++) {
		[a, b, c].forEach((corner, k) => corner.fromBufferAttribute(position, cut.index[piece * 3 + k]))
		if (THREE.Triangle.getBarycoord(point, a, b, c, weights)) {
			const inside = Math.min(weights.x, weights.y, weights.z)
			if (inside > depth) {
				depth = inside
				best = piece
			}
		}
	}
	return [0, 1, 2].map((k) => cut.index[best * 3 + k])
}

/**
 * The change at a point of a triangle, blended from its corners'.
 *
 * @param {ArrayLike<number>} change - The change per vertex
 * @param {number[]} corners - The triangle's three vertices
 * @param {THREE.BufferAttribute} position - Where the vertices are
 * @param {THREE.Vector3} point - The point, in the same space
 * @return {?number} The change; null on a triangle with no surface
 */
export function changeOn(change, corners, position, point) {
	const [a, b, c] = corners.map((v) => new THREE.Vector3().fromBufferAttribute(position, v))
	const weights = THREE.Triangle.getBarycoord(point, a, b, c, new THREE.Vector3())
	return weights && change[corners[0]] * weights.x + change[corners[1]] * weights.y + change[corners[2]] * weights.z
}

/**
 * The pieces of the earlier version that are off the open one, drawn where they were: over
 * the open model, following it, and in the scene beside it like the colours.
 *
 * @param {THREE.Scene} scene - Where it goes
 * @param {THREE.Object3D} openRoot - The open model
 * @param {{positions: Float32Array, index: Uint32Array, change: Float32Array}} gone - From
 *   compare/versionChanges.measureChanges, placed in the scene as it was measured; its change
 *   finite
 * @param {THREE.Matrix4} placed - The open model's world matrix when it was
 * @param {THREE.Material} material - What it is drawn with
 * @return {{object: THREE.Mesh, sync: function(): void, hold: function(boolean): void, dispose: function(): void}}
 *   It, kept out of sight until `hold(false)`
 */
export function createGoneOverlay(scene, openRoot, gone, placed, material) {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(gone.positions, 3))
	geometry.setAttribute('change', new THREE.BufferAttribute(gone.change, 1))
	geometry.setIndex(ownFaces(gone.index, placed))
	// Kept in the open model's own space, so that it goes where the model goes
	geometry.applyMatrix4(placed.clone().invert())

	const object = new THREE.Mesh(geometry, material)
	object.name = 'tdv-changes-gone'
	object.matrixAutoUpdate = false
	object.userData.viewerOverlay = true
	// After the colours on the model, which show through it
	object.renderOrder = 2
	let held = true
	const follow = () => {
		object.matrix.copy(openRoot.matrixWorld)
		object.matrixWorld.copy(openRoot.matrixWorld)
	}
	const sync = () => {
		follow()
		object.visible = !held
		for (let node = openRoot; node; node = node.parent) {
			object.visible &&= node.visible
		}
	}
	object.onBeforeRender = follow
	sync()
	scene.add(object)
	return {
		object,
		sync,
		hold: (value) => {
			held = value
			sync()
		},
		dispose: () => {
			object.removeFromParent()
			geometry.dispose()
			material.dispose()
		},
	}
}

/**
 * The change at a hit on what is no longer there.
 *
 * @param {object} hit - A raycast hit on createGoneOverlay's object
 * @return {number} The change, in scene units
 */
export function goneChangeAt(hit) {
	const { position, change } = hit.object.geometry.attributes
	return changeOn(change.array, [hit.face.a, hit.face.b, hit.face.c], position, hit.object.worldToLocal(hit.point.clone())) ?? 0
}
