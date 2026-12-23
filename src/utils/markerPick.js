/**
 * Which note's marker a click is on. Markers are drawn over the model wherever they are, so
 * one that can be seen can be clicked, though the model is in front of it.
 */

import { toRaw } from 'vue'
import { worldPerPixel } from './markerScale.js'

/** How near a marker a click may land, in CSS px: a finger covers what it points at. */
const MOUSE_REACH_PX = 8
const TOUCH_REACH_PX = 16

/**
 * @param {Array<{point: import('three').Vector3, pointMesh: ?import('three').Mesh}>} notes - the annotations
 * @param {MouseEvent} event - a click on the canvas
 * @param {import('three').Camera} camera - what the model is seen through
 * @return {?object} the note whose marker is nearest the click, or null when it is on none
 */
export function noteAt(notes, event, camera) {
	const box = event.target.getBoundingClientRect()
	const reach = event.pointerType === 'touch' ? TOUCH_REACH_PX : MOUSE_REACH_PX
	let found = null
	let nearest = Infinity
	for (const note of notes) {
		const marker = toRaw(note.pointMesh)
		if (!marker?.visible) {
			continue
		}
		const at = marker.position.clone().project(camera)
		// Behind the camera, it is projected onto the screen as if it were in front
		if (at.z < -1 || at.z > 1) {
			continue
		}
		const away = Math.hypot(
			box.left + (at.x + 1) / 2 * box.width - event.clientX,
			box.top + (1 - at.y) / 2 * box.height - event.clientY,
		)
		const radius = (marker.geometry?.parameters?.radius ?? 0) * marker.scale.x / worldPerPixel(camera, marker.position, box.height)
		if (away <= Math.max(reach, radius) && away < nearest) {
			nearest = away
			found = note
		}
	}
	return found
}
