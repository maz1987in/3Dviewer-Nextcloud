/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The camera on two models at once. The other file may be hundreds of times larger than the open
 * one, for which the clipping range was set: without widening it, both would be cut away.
 */

/**
 * Place the camera so that both models are in view, from above and to the side.
 *
 * @param {object} view - From composables/useCamera.js
 * @param {THREE.Box3} box - Around both models
 */
export function framePair(view, box) {
	const { near, far } = view.camera.value
	view.frameBox(box, 1.45)
	// Never narrower than it was, so the smaller model can still be looked at closely
	const camera = view.camera.value
	camera.near = Math.min(camera.near, near)
	camera.far = Math.max(camera.far, far)
	camera.updateProjectionMatrix()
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

/**
 * Where the viewer's camera is now, to tell later whether it was moved since.
 *
 * @param {object} view - The viewer's camera (useCamera)
 * @return {function(): boolean} Whether it has moved, zoomed or been changed for the other one
 */
export function cameraMoved(view) {
	const camera = view.camera.value
	const { zoom } = camera
	const position = camera.position.clone()
	const target = view.controls.value.target.clone()
	// The controls settle to within rounding of where they were put
	const still = 1e-4 * position.distanceTo(target)
	return () => view.camera.value !== camera
		|| Math.abs(camera.zoom - zoom) > 1e-4 * zoom
		|| camera.position.distanceTo(position) > still
		|| view.controls.value.target.distanceTo(target) > still
}
