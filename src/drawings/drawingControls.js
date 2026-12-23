/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The orbit controls for a flat drawing: a sheet lying in one plane, looked at from the front.
 * A drag slides it, as in a CAD program or a map, and zooming keeps what is under the pointer
 * where it is. Nothing tilts it, whatever moved the camera: a drawing seen from the side is
 * skewed, and from behind its text is mirrored.
 */

import { MOUSE, TOUCH } from 'three'

/** The controls steered for a drawing, each with where its sheet is and how to put it back */
const steered = new WeakMap()

/** The settings a drawing changes, which another model gets back */
const CHANGED = ['enableRotate', 'screenSpacePanning', 'zoomToCursor', 'mouseButtons', 'touches']

/**
 * Put the camera in front of the sheet, over what it looks at and as far away as it is.
 *
 * OrbitControls leaves its target off the sheet when it zooms to the pointer, short of it by
 * the slant of the pointer's ray: the next steps would each come less close, and stop before
 * the sheet, with a drag that hardly moves it. So the target is put back on the sheet too.
 *
 * @param {object} controls - The OrbitControls
 * @param {number} plane - Where the sheet is on the z axis
 */
function keepFacing(controls, plane) {
	const { object: camera, target } = controls
	const { x, y, z } = camera.position
	const distance = camera.position.distanceTo(target)
	const aside = Math.hypot(x - target.x, y - target.y)
	if (aside > distance * 1e-6 || z <= Math.max(plane, target.z)) {
		camera.position.set(target.x, target.y, plane + distance)
		target.z = plane
		camera.lookAt(target)
	} else {
		target.set(x, y, plane)
	}

	// Close up, the sheet would come nearer than the camera draws: the fit set that for its
	// own distance
	const near = (camera.position.z - plane) / 100
	if (camera.isPerspectiveCamera && camera.near > near * 10) {
		camera.near = near
		camera.updateProjectionMatrix()
	}
}

/**
 * Steer a flat drawing: slide and zoom, no turning.
 *
 * @param {object} controls - The OrbitControls
 * @param {number} plane - Where the sheet is on the z axis
 */
export function steerAsDrawing(controls, plane) {
	const already = steered.get(controls)
	if (already) {
		already.plane = plane
	} else {
		const entry = { plane, before: Object.fromEntries(CHANGED.map((name) => [name, controls[name]])) }
		entry.face = () => keepFacing(controls, entry.plane)
		steered.set(controls, entry)
		// Said by update() for every change, whoever made it, before the frame is drawn
		controls.addEventListener('change', entry.face)
	}
	controls.enableRotate = false
	controls.screenSpacePanning = true
	controls.zoomToCursor = true
	controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }
	controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN }
}

/**
 * Steer a model again, after a drawing: turn, slide and zoom as the controls were set to.
 *
 * @param {object} controls - The OrbitControls
 */
export function steerAsModel(controls) {
	const entry = steered.get(controls)
	if (!entry) {
		return
	}
	steered.delete(controls)
	controls.removeEventListener('change', entry.face)
	Object.assign(controls, entry.before)
}

/**
 * @param {?object} controls - The OrbitControls
 * @return {boolean} Whether they steer a drawing
 */
export const steersDrawing = (controls) => steered.has(controls)

/**
 * Stop the glide a drag leaves behind (damping), so a camera placed next stays where it is
 * put.
 *
 * @param {object} controls - The OrbitControls
 */
export function stopGliding(controls) {
	const { enableDamping } = controls
	// Without damping, an update takes all that is left at once
	controls.enableDamping = false
	controls.update()
	controls.enableDamping = enableDamping
}
