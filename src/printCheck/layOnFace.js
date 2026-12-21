/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Lay a model on a face: turn it so a face points straight down onto the printer's bed, as a
 * slicer's "place on face" does. The model turns about the middle of its box and is then
 * moved along the bed's up so its lowest point is where it was: it still stands on the floor
 * it stood on. Both are measured from its vertices with exploded parts put together
 * (buildVolume.modelExtentMm), once before the turn and once after, on a click only.
 *
 * The turn goes on the model's root, as the transform gizmo's does, so Export and Send to
 * slicer write it; the caller records the root's own transform for the gizmo first.
 */

import * as THREE from 'three'
import { modelExtentMm } from './buildVolume.js'

// Closer to a half turn than this, the shortest turn has no one axis: it is about the width
const OPPOSITE = 1e-9

/**
 * Put a world transform on an object, in its parent's space.
 *
 * @param {THREE.Object3D} object - The object
 * @param {THREE.Matrix4} world - Where it is to be in the world
 */
function placeInWorld(object, world) {
	const local = object.parent
		? object.parent.matrixWorld.clone().invert().multiply(world)
		: world.clone()
	local.decompose(object.position, object.quaternion, object.scale)
	object.updateMatrixWorld(true)
}

/**
 * Turn a model so the world direction `normal` points down onto the bed.
 *
 * @param {THREE.Object3D} root - The model
 * @param {THREE.Vector3} normal - The face's outward direction, in the world
 * @param {{up: THREE.Vector3, width: THREE.Vector3, depth: THREE.Vector3}} axes - The bed's
 *   axes in the world (buildVolume.bedAxes)
 * @return {{position: THREE.Vector3, quaternion: THREE.Quaternion, scale: THREE.Vector3}} The
 *   root's transform before, to put it back
 */
export function layOnFace(root, normal, axes) {
	const was = { position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.clone() }
	const down = axes.up.clone().negate()
	const facing = normal.clone().normalize()
	const turn = new THREE.Quaternion()
	if (facing.dot(down) < -1 + OPPOSITE) {
		// Pointing straight up: turned over about the bed's width
		turn.setFromAxisAngle(axes.width, Math.PI)
	} else {
		turn.setFromUnitVectors(facing, down)
	}
	if (1 - Math.abs(turn.w) < 1e-15) {
		return was
	}

	const before = modelExtentMm(root, axes, 1)
	const pivot = new THREE.Vector3()
		.addScaledVector(axes.width, (before.min.x + before.max.x) / 2)
		.addScaledVector(axes.up, (before.min.y + before.max.y) / 2)
		.addScaledVector(axes.depth, (before.min.z + before.max.z) / 2)
	root.updateWorldMatrix(true, false)
	const world = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
		.multiply(new THREE.Matrix4().makeRotationFromQuaternion(turn))
		.multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
		.multiply(root.matrixWorld)
	placeInWorld(root, world)

	// Back down, or up, to the floor it stood on
	const lift = before.min.y - modelExtentMm(root, axes, 1).min.y
	world.premultiply(new THREE.Matrix4().makeTranslation(axes.up.x * lift, axes.up.y * lift, axes.up.z * lift))
	placeInWorld(root, world)
	return was
}
