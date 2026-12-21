/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Camera framing shared by the viewer and the thumbnail renderer, so a thumbnail
 * shows the model the way the viewer first opens it.
 */

import { Vector3 } from 'three'

/** The height of a view of a drawing, for each height of the drawing: a little clear of its edges. */
const FACING_MARGIN = 1.08

/** The same in the full viewer, whose toolbar covers the top of the view. */
export const TOOLBAR_MARGIN = 1.22

/**
 * @param {THREE.Vector3} size - A drawing's size
 * @param {number} aspect - The view's width over its height
 * @param {number} [margin] - How much higher than the drawing the view is
 * @return {number} The height of a view that shows all of it from the front
 */
export function facingHeight(size, aspect, margin = FACING_MARGIN) {
	return Math.max(size.y * margin, size.x / (aspect > 0 ? aspect : 1) * FACING_MARGIN)
}

/**
 * Compute where to place a perspective camera so a bounding box fills the view.
 *
 * The camera sits on the (0.5, 0.5, 1) diagonal from the box centre, at a distance
 * of `|maxDim / sin(fov / 2)| * 0.75`, and looks at the centre.
 *
 * A flat drawing is looked at from the front instead, as close as it fits (`facing`).
 *
 * @param {THREE.Box3} box - World-space bounding box of the model
 * @param {number} fovDegrees - Camera vertical field of view in degrees
 * @param {object} [options] - For a drawing
 * @param {boolean} [options.facing] - Look at it from the front
 * @param {number} [options.aspect] - The view's width over its height
 * @param {number} [options.margin] - See `facingHeight`
 * @return {{position: number[], target: number[]}|null} Camera position and look-at
 *   target as [x, y, z], or null when the box is empty or the result is not finite
 */
export function computeCameraFit(box, fovDegrees, { facing = false, aspect = 1, margin = FACING_MARGIN } = {}) {
	if (!box || box.isEmpty()) {
		return null
	}

	const size = box.getSize(new Vector3())
	const center = box.getCenter(new Vector3())
	const fov = fovDegrees * (Math.PI / 180)
	if (facing) {
		const distance = facingHeight(size, aspect, margin) / 2 / Math.tan(fov / 2)
		return [distance, center.x, center.y, center.z].every(Number.isFinite) && distance > 0
			? { position: [center.x, center.y, box.max.z + distance], target: [center.x, center.y, center.z] }
			: null
	}

	const maxDim = Math.max(size.x, size.y, size.z)
	const distance = Math.abs(maxDim / Math.sin(fov / 2)) * 0.75

	if (![distance, center.x, center.y, center.z].every(Number.isFinite)) {
		return null
	}

	return {
		position: [
			center.x + distance * 0.5,
			center.y + distance * 0.5,
			center.z + distance,
		],
		target: [center.x, center.y, center.z],
	}
}
