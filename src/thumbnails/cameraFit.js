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
const TOOLBAR_MARGIN = 1.22

/** The height that toolbar covers, with a little room under it, in CSS pixels. */
const BAR = 62

/**
 * The same for a canvas of a certain height. The toolbar covers more of a short one, such as
 * the one above a phone's tools panel, up to where the drawing has half of it.
 *
 * @param {number} height - The canvas's height in CSS pixels
 * @return {number} See `facingHeight`
 */
export const toolbarMargin = (height) => Math.max(TOOLBAR_MARGIN, 1 / Math.max(0.5, 1 - 2 * BAR / height))

/**
 * @param {THREE.Vector3} size - A drawing's size
 * @param {number} aspect - The view's width over its height
 * @param {number} [margin] - How much higher than the drawing the view is
 * @return {number} The height of a view that shows all of it from the front
 */
export function facingHeight(size, aspect, margin = FACING_MARGIN) {
	return Math.max(size.y * margin, size.x / (aspect > 0 ? aspect : 1) * FACING_MARGIN)
}

/** How far towards the edges of a view a model may reach, 1 being the edge. */
const REACH = 0.9

/**
 * The corners of a box as a camera looking at its centre has them.
 *
 * @param {THREE.Box3} box - The box
 * @param {THREE.Vector3} direction - From the box to the camera, of length 1
 * @return {Array<{x: number, y: number, towards: number}>} How far each is from the middle of
 *   the view, to the side and up or down, and how much nearer the camera than the centre
 */
function cornersSeen(box, direction) {
	const right = new Vector3(0, 1, 0).cross(direction)
	if (right.lengthSq() < 1e-12) {
		right.set(1, 0, 0)
	}
	right.normalize()
	const up = new Vector3().crossVectors(direction, right)
	const half = box.getSize(new Vector3()).multiplyScalar(0.5)
	return Array.from({ length: 8 }, (_, i) => {
		const corner = new Vector3(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z)
		return { x: Math.abs(corner.dot(right)), y: Math.abs(corner.dot(up)), towards: corner.dot(direction) }
	})
}

/**
 * How far a perspective camera has to be for the sides of a box to be in a view narrower than
 * it is tall, such as a phone's. A distance is chosen by the view's height, which holds
 * the sides too in any other view.
 *
 * @param {THREE.Box3} box - What to show
 * @param {THREE.Vector3} direction - From its centre to the camera, of length 1
 * @param {number} fovDegrees - Camera vertical field of view in degrees
 * @param {number} aspect - The view's width over its height
 * @param {number} distance - The distance chosen by the height
 * @return {number} That distance, or a longer one
 */
export function distanceHoldingSides(box, direction, fovDegrees, aspect, distance) {
	if (!(aspect > 0 && aspect < 1)) {
		return distance
	}
	const slope = Math.tan(fovDegrees * (Math.PI / 180) / 2) * aspect * REACH
	return cornersSeen(box, direction).reduce((far, { x, towards }) => Math.max(far, x / slope + towards), distance)
}

/**
 * The same for the full viewer's orthographic camera, whose view has a height rather than a
 * distance, with the toolbar over the top of it.
 *
 * @param {THREE.Box3} box - What to show
 * @param {THREE.Vector3} direction - From its centre to the camera, of length 1
 * @param {number} aspect - The view's width over its height
 * @param {number} height - The least the view's height should be
 * @return {number} The height of a view that shows all of it
 */
export function heightHolding(box, direction, aspect, height) {
	return cornersSeen(box, direction).reduce((tall, { x, y }) => Math.max(tall, 2 * y * TOOLBAR_MARGIN, 2 * x / REACH / (aspect > 0 ? aspect : 1)), height)
}

/** Where a model is first looked at from: from its centre, the camera's place at a distance of 1. */
const OPENING = new Vector3(0.5, 0.5, 1)

/**
 * Compute where to place a perspective camera so a bounding box fills the view.
 *
 * The camera sits on the (0.5, 0.5, 1) diagonal from the box centre, at a distance
 * of `|maxDim / sin(fov / 2)| * 0.75`, or as much more as a narrow view needs to show its
 * sides, and looks at the centre.
 *
 * A flat drawing is looked at from the front instead, as close as it fits (`facing`).
 *
 * @param {THREE.Box3} box - World-space bounding box of the model
 * @param {number} fovDegrees - Camera vertical field of view in degrees
 * @param {object} [options] - The view, and how to look at a drawing
 * @param {boolean} [options.facing] - Look at it from the front, for a drawing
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
	const direction = OPENING.clone().normalize()
	const distance = distanceHoldingSides(box, direction, fovDegrees, aspect, Math.abs(maxDim / Math.sin(fov / 2)) * 0.75 * OPENING.length()) / OPENING.length()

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
