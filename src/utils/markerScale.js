/**
 * Markers and labels are sized to the model, so they are in proportion to it when it is
 * seen whole. Come near a detail, though, and one sized to the building would cover the
 * door: from there on they keep to a size on the screen instead.
 */

import { Vector3 } from 'three'

/** The most each is drawn at, in CSS px, at its default share of the model: a radius, a radius and a height. */
const POINT_PX = 7
const LINE_PX = 2
const LABEL_PX = 32
/** Between a marker and its label, in px */
const GAP_PX = 3
/** As much of a note as its label shows, in characters */
const LABEL_CHARS = 40

/**
 * @param {import('three').Camera} camera - what the model is seen through
 * @param {import('three').Vector3} point - where in the scene
 * @param {number} height - the canvas's height, in px
 * @return {number} the length in the scene that one pixel covers there
 */
export function worldPerPixel(camera, point, height) {
	if (camera.isOrthographicCamera) {
		return (camera.top - camera.bottom) / camera.zoom / height
	}
	const e = camera.matrixWorld.elements
	const p = camera.position
	// Along the view, not as the crow flies: what is at the side of the picture is no smaller
	const depth = Math.max(camera.near, Math.abs((point.x - p.x) * e[8] + (point.y - p.y) * e[9] + (point.z - p.z) * e[10]))
	return 2 * depth * Math.tan(camera.fov * Math.PI / 360) / camera.zoom / height
}

/**
 * What a point, a line or a label is held to on the screen. The person's own setting counts
 * near as it does far: twice the share of the model is twice the pixels.
 *
 * @param {number} size - its size in the scene: a radius, or a label's height
 * @param {number} percent - its share of the model, as set
 * @return {{size: number, px: number}}
 */
export const pointLimit = (size, percent) => ({ size, px: POINT_PX * percent / 1.5 })
export const lineLimit = (size, percent) => ({ size, px: LINE_PX * percent / 0.8 })
export const labelLimit = (size, percent) => ({ size, px: LABEL_PX * percent / 4 })

const scaleOf = ({ size, px }, perPixel) => Math.min(1, px * perPixel / size)
const up = new Vector3()

/**
 * Size one marker for the frame about to be drawn, and put a label above what it names.
 * `userData.limit` says what to hold it to: pointLimit() and the like, with `line` for a
 * line, which keeps its length, and `anchor` and `above` for a label: the point it names,
 * and the limit of what is drawn there.
 *
 * @param {import('three').Object3D} object - anything in the scene
 * @param {object} view - how it is seen
 * @param {import('three').Camera} view.camera - its matrixWorld as it will be drawn
 * @param {number} view.height - the canvas's height in px, or 0 in a headset
 * @param {import('three').Vector3} view.target - what the view turns about
 */
export function fitToScreen(object, { camera, height, target }) {
	const limit = object.userData?.limit
	if (!limit) {
		return
	}
	if (limit.line) {
		// One end may be beside the camera and the other far away: as thick as a line is
		// where the person is looking
		const scale = scaleOf(limit, worldPerPixel(camera, target, height))
		object.scale.set(scale, object.scale.y, scale)
		return
	}
	const perPixel = worldPerPixel(camera, limit.anchor ?? object.position, height)
	const scale = scaleOf(limit, perPixel)
	object.scale.setScalar(scale)
	if (limit.anchor) {
		const reach = limit.above.size * scaleOf(limit.above, perPixel) + limit.size * scale / 2
		up.setFromMatrixColumn(camera.matrixWorld, 1)
		object.position.copy(limit.anchor).addScaledVector(up, reach + (height ? GAP_PX * perPixel : 0))
	}
}

/**
 * Ready every marker and label for the frame about to be drawn: sized to the screen, and a
 * label turned to the viewer, so it can be read from any side.
 *
 * @param {import('three').Object3D} root - what holds them, or the whole scene
 * @param {object} viewer - what draws the frame
 * @param {import('three').Camera} viewer.camera - the camera it is drawn with
 * @param {?object} viewer.controls - what turns the view, if anything does
 * @param {import('three').WebGLRenderer} viewer.renderer - the renderer
 */
export function readyMarkers(root, { camera, controls, renderer }) {
	// The canvas as it is on the page: a video or a picture taken larger shows the
	// markers as large in it as they are here
	const presenting = renderer.xr?.isPresenting
	if (!presenting) { camera.updateMatrixWorld() }
	const view = {
		camera,
		height: presenting ? 0 : renderer.domElement?.clientHeight ?? 0,
		target: controls?.target ?? camera.position,
	}
	root.traverse((object) => {
		fitToScreen(object, view)
		if (object.userData?.isBillboard === true) {
			object.lookAt(camera.position)
		}
	})
}

/**
 * @param {string} text - a note's text, as it is read
 * @return {string} the start of it, for its label: a whole paragraph would be a line longer
 *   than the model, and the panel has it all
 */
export function labelStart(text) {
	const line = String(text).replace(/\s+/g, ' ').trim()
	const characters = Array.from(line)
	return characters.length > LABEL_CHARS ? `${characters.slice(0, LABEL_CHARS).join('').trimEnd()}…` : line
}
