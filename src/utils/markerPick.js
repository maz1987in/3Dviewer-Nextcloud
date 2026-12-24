/**
 * Which note's marker or label a click is on. They are drawn over the model wherever they are, so
 * one that can be seen can be clicked, though the model is in front of it.
 */

import { toRaw } from 'vue'
import { worldPerPixel } from './markerScale.js'

/** How near a marker a click may land, in CSS px: a finger covers what it points at. */
const MOUSE_REACH_PX = 8
const TOUCH_REACH_PX = 16

/**
 * @param {Array<{pointMesh: ?import('three').Mesh, textMesh: ?import('three').Mesh}>} notes - the annotations
 * @param {MouseEvent} event - a click on the canvas
 * @param {import('three').Camera} camera - what the model is seen through
 * @param {boolean} [touch] - whether a finger made the click
 * @return {?object} the note whose marker is nearest the click, or whose label it is on, or null
 */
export function noteAt(notes, event, camera, touch = false) {
	const box = event.target.getBoundingClientRect()
	const reach = touch ? TOUCH_REACH_PX : MOUSE_REACH_PX
	// How far a click is from the middle of something drawn, in px, and what a pixel covers there
	const from = (mesh) => {
		const at = mesh.position.clone().project(camera)
		// Behind the camera, it is projected onto the screen as if it were in front
		return !mesh.visible || at.z < -1 || at.z > 1
			? null
			: {
				x: Math.abs(box.left + (at.x + 1) / 2 * box.width - event.clientX),
				y: Math.abs(box.top + (1 - at.y) / 2 * box.height - event.clientY),
				depth: at.z,
				perPixel: worldPerPixel(camera, mesh.position, box.height) / mesh.scale.x,
			}
	}
	let found = null
	let nearest = Infinity
	const offer = (note, distance) => {
		if (distance < nearest) {
			nearest = distance
			found = note
		}
	}
	for (const note of notes) {
		const marker = toRaw(note.pointMesh)
		const click = marker && from(marker)
		const away = click && Math.hypot(click.x, click.y)
		if (click && away <= Math.max(reach, marker.geometry.parameters.radius / click.perPixel)) {
			offer(note, away)
		}
	}
	if (found) {
		return found
	}
	// On no marker: on a label, the one in front of others
	for (const note of notes) {
		const label = toRaw(note.textMesh)
		const click = label && from(label)
		const { width, height } = label?.geometry.parameters ?? {}
		if (click && click.x <= width / 2 / click.perPixel && click.y <= height / 2 / click.perPixel) {
			offer(note, click.depth)
		}
	}
	return found
}
