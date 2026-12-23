/**
 * Framing a model in the full viewer: that all of it is on the screen, on a narrow one too,
 * and that Fit, Reset and Auto-rotate start from what is shown, in either projection.
 */
import * as THREE from 'three'
import { useCamera } from '../../../src/composables/useCamera.js'

jest.mock('@nextcloud/router', () => ({ imagePath: (app, file) => `/${app}/${file}` }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const PHONE = [390, 844]
const TABLET = [820, 1074]
const DESKTOP = [1280, 720]

const cube = (size = 20) => {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size))
	mesh.position.y = size / 2
	mesh.updateMatrixWorld(true)
	return mesh
}

const started = async ([width, height]) => {
	const view = useCamera()
	view.initCamera(width, height)
	const canvas = document.createElement('canvas')
	await view.setupControls({ domElement: canvas })
	view.controls.value.enableDamping = false
	return view
}

/** How far from the middle of the screen the model reaches: 1 is the edge; and in depth, -1 to 1 */
const reach = (view, object) => {
	const camera = view.camera.value
	camera.updateMatrixWorld(true)
	const box = new THREE.Box3().setFromObject(object)
	const reached = { x: 0, y: 0, z: 0 }
	for (let i = 0; i < 8; i++) {
		const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera)
		for (const axis of ['x', 'y', 'z']) reached[axis] = Math.max(reached[axis], Math.abs(corner[axis]))
	}
	return reached
}

const looking = (view) => view.camera.value.position.clone().sub(view.controls.value.target).normalize()

/** A stand-in renderer: what render() does to the camera is what is tested */
const frame = (view) => view.render({ render: () => {} }, new THREE.Scene())

describe('all of the model on the screen', () => {
	it.each([['phone', PHONE], ['tablet', TABLET]])('a cube, as it opens, fitted and reset on a %s', async (_, size) => {
		const view = await started(size)
		const model = cube()
		view.fitCameraToObject(model)
		expect(reach(view, model).x).toBeLessThan(0.95)
		view.fitToView(model)
		expect(reach(view, model).x).toBeLessThan(0.95)
		view.resetView()
		expect(reach(view, model).x).toBeLessThan(0.95)
	})

	it('opens where it always has on a wide screen', async () => {
		const view = await started(DESKTOP)
		view.fitCameraToObject(cube())
		const d = 20 / Math.sin(37.5 * Math.PI / 180) * 0.75
		expect(view.camera.value.position.toArray()).toEqual([d / 2, 10 + d / 2, d].map((n) => expect.closeTo(n, 6)))
	})

	it('and in orthographic, on a phone and on a desktop', async () => {
		for (const size of [PHONE, DESKTOP]) {
			const view = await started(size)
			const model = cube()
			view.fitCameraToObject(model)
			view.toggleCameraProjection()
			expect(reach(view, model).x).toBeLessThan(0.95)
			view.fitToView(model)
			expect(reach(view, model).x).toBeLessThan(0.95)
			expect(reach(view, model).y).toBeLessThan(0.95)
			view.fitCameraToObject(model)
			expect(reach(view, model).x).toBeLessThan(0.95)
			expect(reach(view, model).y).toBeLessThan(0.95)
		}
	})

	it('is framed again when the screen is turned, unless the reader moved the view', async () => {
		const view = await started([844, 390])
		const model = cube()
		view.fitCameraToObject(model)
		view.onWindowResize(...PHONE)
		expect(reach(view, model).x).toBeLessThan(0.95)

		view.camera.value.position.set(5, 6, 40)
		view.onWindowResize(844, 390)
		expect(view.camera.value.position.toArray()).toEqual([5, 6, 40])
		view.onWindowResize(...PHONE)
		view.resetView()
		expect(reach(view, model).x).toBeLessThan(0.95)
	})
})

describe('Fit to view', () => {
	it('brings back a model that was panned away, from the same angle', async () => {
		const view = await started(DESKTOP)
		const model = cube()
		view.fitCameraToObject(model)
		const pan = new THREE.Vector3(60, 5, -10)
		view.camera.value.position.add(pan)
		view.controls.value.target.add(pan)
		const before = looking(view)

		view.fitToView(model)

		expect(view.controls.value.target.toArray()).toEqual([0, 10, 0].map((n) => expect.closeTo(n, 6)))
		expect(looking(view).distanceTo(before)).toBeLessThan(1e-6)
		expect(reach(view, model).x).toBeLessThan(1)
		// Reset still goes to the opening view
		view.resetView()
		expect(view.camera.value.position.z).toBeCloseTo(20 / Math.sin(37.5 * Math.PI / 180) * 0.75, 6)
	})
})

describe('Auto-rotate', () => {
	it('starts from the angle in view, not from the front', async () => {
		const view = await started(DESKTOP)
		view.fitCameraToObject(cube())
		const before = view.camera.value.position.clone()
		view.toggleAutoRotate()
		view.setAutoRotateSpeed(2)
		frame(view)
		// One frame turns by 0.02 rad
		expect(view.camera.value.position.y).toBeCloseTo(before.y, 6)
		expect(view.camera.value.position.distanceTo(before)).toBeGreaterThan(0)
		expect(view.camera.value.position.distanceTo(before)).toBeLessThan(0.021 * before.length())
	})

	it('switched on before the model is there, starts from where the model is framed', async () => {
		const view = await started(DESKTOP)
		view.toggleAutoRotate()
		frame(view)
		view.fitCameraToObject(cube())
		const before = view.camera.value.position.clone()
		frame(view)
		expect(view.camera.value.position.distanceTo(before)).toBeLessThan(0.021 * before.length())
	})
})

describe('orthographic', () => {
	it('Reset view puts the zoom back', async () => {
		const view = await started(DESKTOP)
		const model = cube()
		view.fitCameraToObject(model)
		view.toggleCameraProjection()
		const opened = view.camera.value.zoom
		view.camera.value.zoom = opened * 3
		view.resetView()
		expect(view.camera.value.zoom).toBeCloseTo(opened, 6)
		expect(view.camera.value.projectionMatrix.elements[5]).toBeCloseTo(opened * 2 / 10, 6)
	})

	it('Reset view goes to the zoom of the opening view when it was switched to from close by', async () => {
		const view = await started(DESKTOP)
		const model = cube()
		view.fitCameraToObject(model)
		const opening = view.camera.value.position.clone()
		view.camera.value.position.lerp(view.controls.value.target, 0.5)
		view.toggleCameraProjection()
		const close = view.camera.value.zoom
		view.resetView()
		expect(view.camera.value.position.distanceTo(opening)).toBeLessThan(1e-6)
		expect(view.camera.value.zoom).toBeCloseTo(close / 2, 6)
	})

	it('the controller zooms', async () => {
		const view = await started(DESKTOP)
		view.fitCameraToObject(cube())
		view.toggleCameraProjection()
		const { zoom } = view.camera.value
		view.zoomBy(2)
		expect(view.camera.value.zoom).toBeCloseTo(zoom * 2, 6)
		view.camera.value.position.toArray().forEach((n) => expect(Number.isFinite(n)).toBe(true))
		view.controls.value.maxZoom = zoom * 3
		view.zoomBy(2)
		expect(view.camera.value.zoom).toBeCloseTo(zoom * 3, 6)
	})

	it('draws all of a model larger than the range it starts with', async () => {
		const view = await started(DESKTOP)
		const model = cube(5000)
		view.fitCameraToObject(model)
		view.toggleCameraProjection()
		expect(reach(view, model).z).toBeLessThan(1)
	})
})

describe('two models compared', () => {
	it.each(['perspective', 'orthographic'])('are both in view in %s', async (projection) => {
		const view = await started(DESKTOP)
		const pair = new THREE.Group()
		const other = cube()
		other.position.x = 30
		pair.add(cube(), other)
		pair.updateMatrixWorld(true)
		view.fitCameraToObject(pair.children[0])
		if (projection === 'orthographic') view.toggleCameraProjection()

		view.frameBox(new THREE.Box3().setFromObject(pair))

		expect(view.camera.value.position.toArray().every(Number.isFinite)).toBe(true)
		const { x, y, z } = reach(view, pair)
		expect(Math.max(x, y, z)).toBeLessThan(1)
	})
})
