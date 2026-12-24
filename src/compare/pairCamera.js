/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import * as THREE from 'three'
import { VIEWER_CONFIG } from '../config/viewer-config.js'

/**
 * The camera on two models at once. The other file may be hundreds of times larger than the open
 * one, for which the clipping range was set: without widening it, both would be cut away.
 */

/**
 * Place a camera so that both models are in view, from above and to the side.
 *
 * @param {THREE.PerspectiveCamera|THREE.OrthographicCamera} camera - Moved, its projection updated
 * @param {THREE.Box3} box - Around both models
 * @return {{center: THREE.Vector3, distance: number}} What to look at, and from how far
 */
export function framePair(camera, box) {
	const center = box.getCenter(new THREE.Vector3())
	const size = box.getSize(new THREE.Vector3())
	// Without perspective there is no angle of its own: seen as large as with it
	const half = THREE.MathUtils.degToRad(camera.fov ?? VIEWER_CONFIG.camera.fov) / 2
	const along = Math.max(size.x, size.y, size.z) / Math.sin(half) * 1.2 * 0.7
	camera.position.copy(center).addScalar(along)
	const distance = camera.position.distanceTo(center)
	if (!(distance > 0)) {
		return { center, distance }
	}
	if (camera.isOrthographicCamera) {
		camera.zoom = VIEWER_CONFIG.camera.orthographic.frustumSize / (2 * Math.tan(half) * distance)
	}
	// Never narrower than it was, so the smaller model can still be looked at closely
	camera.near = Math.min(camera.near, distance / 100)
	camera.far = Math.max(camera.far, distance * 100)
	camera.updateProjectionMatrix()
	return { center, distance }
}

/**
 * The clipping range of each camera, for leaving Compare to put back: a wide one tells near
 * surfaces apart less well.
 *
 * @param {Array<?THREE.Camera>} cameras - The viewer's, with and without perspective
 * @return {function(): void} Puts them back
 */
export function rememberClipping(cameras) {
	const ranges = cameras.filter(Boolean).map((camera) => ({ camera, near: camera.near, far: camera.far }))
	return () => ranges.forEach(({ camera, near, far }) => {
		camera.near = near
		camera.far = far
		camera.updateProjectionMatrix()
	})
}
