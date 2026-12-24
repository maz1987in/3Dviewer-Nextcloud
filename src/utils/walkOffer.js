/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Whether Walk (walk/walker.js) is offered for a model: one that a person can stand in.
 */

import { Box3, Vector3 } from 'three'
import { isFlatDrawing } from '../drawings/drawing.js'

/** The longest side of the smallest room, in millimetres */
const ROOM = 3000

/**
 * @param {THREE.Object3D} root - The model
 * @return {number} The longest side of the box round it, in scene units; 0 for an empty one
 */
export function longestSide(root) {
	const box = new Box3().setFromObject(root)
	return box.isEmpty() ? 0 : Math.max(...box.getSize(new Vector3()).toArray())
}

/**
 * @param {THREE.Object3D} root - The model
 * @return {boolean} Whether it was made from an IFC file, whose parts carry their element's id
 */
function isIfc(root) {
	let found = false
	root.traverse((child) => { found ||= Boolean(child.userData.ifc) })
	return found
}

/**
 * @param {?THREE.Object3D} root - The model that is open
 * @param {number} millimetresPerUnit - Millimetres per scene unit (sourceUnits.js)
 * @return {boolean} Whether to offer walking through it
 */
export function offersWalk(root, millimetresPerUnit) {
	if (!root || isFlatDrawing(root) || root.name === 'GCodeToolpath') {
		return false
	}
	// Of a place more often than not, in a unit that may be a guess
	if (root.userData.tdvPointCloud || root.userData.tdvSplat) {
		return true
	}
	return longestSide(root) * millimetresPerUnit >= ROOM || isIfc(root)
}
