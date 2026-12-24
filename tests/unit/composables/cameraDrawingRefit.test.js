import * as THREE from 'three'
import { useCamera } from '../../../src/composables/useCamera.js'

const mesh = (geometry, flat) => {
	const made = new THREE.Mesh(geometry)
	if (flat) made.userData.tdvDrawing = { flat: true }
	return made
}

/** A 200 x 100 drawing about the origin, or something solid, fitted on a canvas of that size. */
function fitted(width, height, projection = 'perspective', model = mesh(new THREE.PlaneGeometry(200, 100), true)) {
	const camera = useCamera()
	camera.initCamera(width, height)
	camera.controls.value = { target: new THREE.Vector3(), update() {}, dispose() {} }
	if (projection === 'orthographic') camera.toggleCameraProjection()
	camera.fitCameraToObject(model)
	return camera
}

/** Where a point of the model is on the canvas: over 1 is off its sides, or its top. */
function seen(camera, x, y = 0) {
	const active = camera.camera.value
	active.updateMatrixWorld(true)
	return new THREE.Vector3(x, y, 0).project(active)
}

/** The part of the canvas's width the drawing takes. */
const across = (camera) => seen(camera, 100).x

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

		camera.resetView()
		expect(across(camera)).toBeCloseTo(1 / 1.08, 2)
	})

	it('stays as it is once somebody has slid it', () => {
		const camera = fitted(390, 388, projection)
		const active = camera.camera.value
		active.position.x += 5
		camera.controls.value.target.x += 5
		const place = active.position.toArray()

		camera.onWindowResize(390, 794)
		expect(active.position.toArray()).toEqual(place)
	})

	it('is not lost while the canvas has no size', () => {
		const camera = fitted(390, 388, projection)
		camera.onWindowResize(0, 0)
		camera.onWindowResize(390, 794)
		expect(across(camera)).toBeCloseTo(1 / 1.08, 2)
	})

	it.each([[400, 800], [800, 800], [2400, 800]])('shows its whole width on a canvas of %d x %d', (width, height) => {
		const camera = fitted(390, 388, projection)
		camera.onWindowResize(width, height, true)
		expect(across(camera)).toBeLessThan(1)
	})

	it.each([300, 388, 800])('is clear of the top bar on a phone\'s canvas %d high', (height) => {
		const camera = fitted(390, 388, projection)
		camera.onWindowResize(3 * height, height, true)
		const top = seen(camera, 0, 50).y

		expect((1 - top) / 2 * height).toBeGreaterThan(56)
		expect(top * height).toBeGreaterThan(height / 2 - 1)
	})
})

describe('a solid model, when the canvas changes shape', () => {
	const solid = () => fitted(390, 388, 'perspective', mesh(new THREE.BoxGeometry(200, 100, 100)))

	it('is fitted again, as its sides would be cut off', () => {
		const camera = solid()
		camera.onWindowResize(390, 794)
		expect(seen(camera, 100).x).toBeLessThan(1)
		expect(seen(camera, -100).x).toBeGreaterThan(-1)
	})

	it('stays as it is once somebody has moved the camera', () => {
		const camera = solid()
		camera.camera.value.position.multiplyScalar(0.5)
		const before = camera.camera.value.position.toArray()
		camera.onWindowResize(390, 794)
		expect(camera.camera.value.position.toArray()).toEqual(before)
	})
})
