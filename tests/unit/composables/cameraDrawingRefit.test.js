import * as THREE from 'three'
import { useCamera } from '../../../src/composables/useCamera.js'

/** A 200 x 100 drawing about the origin, fitted on a canvas of that size. */
function fitted(width, height, projection = 'perspective') {
	const camera = useCamera()
	camera.initCamera(width, height)
	camera.controls.value = { target: new THREE.Vector3(), update() {}, dispose() {} }
	if (projection === 'orthographic') camera.toggleCameraProjection()
	const drawing = new THREE.Mesh(new THREE.PlaneGeometry(200, 100))
	drawing.userData.tdvDrawing = { flat: true }
	camera.fitCameraToObject(drawing)
	return camera
}

/** The part of the canvas's width the drawing takes: over 1 runs off its sides. */
function across(camera) {
	const active = camera.camera.value
	active.updateMatrixWorld(true)
	return new THREE.Vector3(100, 0, 0).project(active).x
}

describe.each(['perspective', 'orthographic'])('a drawing in a %s view, when the canvas changes shape', (projection) => {
	it('is fitted again', () => {
		const camera = fitted(390, 388, projection)
		expect(across(camera)).toBeCloseTo(1 / 1.08, 2)

		camera.onWindowResize(390, 794)
		expect(across(camera)).toBeCloseTo(1 / 1.08, 2)
	})

	it('stays as it is once somebody has zoomed, and Reset view shows it all', () => {
		const camera = fitted(390, 388, projection)
		const active = camera.camera.value
		if (projection === 'orthographic') active.zoom *= 2
		else active.position.z /= 2
		const { zoom, position: { z } } = active

		camera.onWindowResize(390, 794)
		expect([active.zoom, active.position.z]).toEqual([zoom, z])

		if (projection === 'perspective') {
			camera.resetView()
			expect(across(camera)).toBeCloseTo(1 / 1.08, 2)
		}
	})

	it('is not lost while the canvas has no size', () => {
		const camera = fitted(390, 388, projection)
		camera.onWindowResize(0, 0)
		camera.onWindowResize(390, 794)
		expect(across(camera)).toBeCloseTo(1 / 1.08, 2)
	})
})

it('a solid model keeps its camera', () => {
	const camera = fitted(390, 388)
	camera.fitCameraToObject(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)))
	const before = camera.camera.value.position.toArray()
	camera.onWindowResize(390, 794)
	expect(camera.camera.value.position.toArray()).toEqual(before)
})
