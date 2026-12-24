/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Where the camera stands to see a whole drawing, from the front and as close as it fits.
 * Unlike a solid's, this fit depends on the shape of the window: a drawing fitted to a
 * short, wide canvas runs off the sides of a tall one.
 */

import { Vector3 } from 'three'
import { VIEWER_CONFIG } from '../config/viewer-config.js'
import { DEFAULT_CAMERA_FOV } from '../config/cameraDefaults.js'
import { computeCameraFit, facingHeight, TOOLBAR_MARGIN } from '../thumbnails/cameraFit.js'

/** The height the viewer's top bar covers, with a little room under it, in CSS pixels. */
const BAR = 62

/**
 * How much higher than the drawing the view is. The bar covers more of a short canvas, such
 * as the one above a phone's tools panel, up to where the drawing has half of it.
 *
 * @param {number} height - The canvas's height in CSS pixels
 * @return {number} See `facingHeight`
 */
const toolbarMargin = (height) => Math.max(TOOLBAR_MARGIN, 1 / Math.max(0.5, 1 - 2 * BAR / height))

/**
 * @param {import('three').Box3} box - The drawing's bounds
 * @param {import('three').Vector3} center - What the camera looks at
 * @param {?import('three').PerspectiveCamera} camera - Whose field of view and shape count
 * @param {number} [height] - The canvas's height in CSS pixels, where the bar may cover much of it
 * @return {{position: import('three').Vector3, target: import('three').Vector3, distance: number, zoom: number}}
 *   `zoom` is the orthographic camera's
 */
export function drawingFit(box, center, camera, height = Infinity) {
	const margin = toolbarMargin(height)
	const aspect = camera?.aspect || 1
	const distance = computeCameraFit(box, camera?.fov ?? DEFAULT_CAMERA_FOV, { facing: true, aspect, margin }).position[2] - center.z
	return {
		position: new Vector3(center.x, center.y, center.z + distance),
		target: center.clone(),
		distance,
		zoom: VIEWER_CONFIG.camera.orthographic.frustumSize / facingHeight(box.getSize(new Vector3()), aspect, margin),
	}
}

/**
 * Whether the camera still stands where a fit put it: nobody has turned, moved or zoomed it.
 *
 * @param {import('three').Camera} camera - The camera in use
 * @param {import('three').Vector3} target - What it looks at
 * @param {{position: import('three').Vector3, target: import('three').Vector3, distance: number, zoom: number}} fit - From `drawingFit`
 * @return {boolean} True when it does
 */
export function isAtFit(camera, target, fit) {
	const near = fit.distance / 1000
	return camera.position.distanceTo(fit.position) < near
		&& target.distanceTo(fit.target) < near
		&& (!camera.isOrthographicCamera || Math.abs(camera.zoom / fit.zoom - 1) < 0.001)
}
