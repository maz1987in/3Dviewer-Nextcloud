/**
 * How large a marker is on the screen, for a marker whose size is set on the model.
 */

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
	const depth = Math.abs((point.x - p.x) * e[8] + (point.y - p.y) * e[9] + (point.z - p.z) * e[10])
	return 2 * depth * Math.tan(camera.fov * Math.PI / 360) / camera.zoom / height
}
