import * as THREE from 'three'
import { cameraMoved, framePair, rememberClipping } from '../../../src/compare/pairCamera.js'
import { useCamera } from '../../../src/composables/useCamera.js'

jest.mock('@nextcloud/router', () => ({ imagePath: (app, file) => `/${app}/${file}` }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const boxOf = (min, max) => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max))

/** Whether every corner of a box is on the screen and inside the clipping range. */
function inView(camera, box) {
	camera.updateMatrixWorld()
	return [0, 1, 2, 3, 4, 5, 6, 7].every((i) => {
		const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
		return corner.project(camera).toArray().every((value) => value >= -1 && value <= 1)
	})
}

/** The viewer's camera, its clipping range as set for a part of 60 mm. */
const started = async (projection) => {
	const view = useCamera()
	view.initCamera(1280, 800)
	await view.setupControls({ domElement: document.createElement('canvas') })
	if (projection === 'orthographic') {
		view.toggleCameraProjection()
	}
	Object.assign(view.camera.value, { near: 0.74, far: 7392 })
	return view
}

describe.each(['perspective', 'orthographic'])('in %s', (projection) => {
	test.each([
		['two parts', boxOf([-75, 0, -20], [75, 20, 20])],
		['a part and a building', boxOf([-9030, 0, -4000], [15000, 3000, 4000])],
	])('%s are in view', async (_, box) => {
		const view = await started(projection)
		framePair(view, box)

		expect(inView(view.camera.value, box)).toBe(true)
		expect(view.controls.value.target.distanceTo(box.getCenter(new THREE.Vector3()))).toBeCloseTo(0, 6)
	})

	test('two models of no size leave the projection as it was', async () => {
		const view = await started(projection)
		const { near, far, zoom } = view.camera.value
		framePair(view, boxOf([1, 2, 3], [1, 2, 3]))
		expect([view.camera.value.near, view.camera.value.far, view.camera.value.zoom]).toEqual([near, far, zoom])
	})

	test('the clipping range only grows, and goes back', async () => {
		const view = await started(projection)
		const camera = view.camera.value
		const { near, far } = camera
		const putBack = rememberClipping([camera, null])

		framePair(view, boxOf([-9030, 0, -4000], [15000, 3000, 4000]))
		expect(camera.near).toBe(near)
		expect(camera.far).toBeGreaterThan(far)

		putBack()
		expect([camera.near, camera.far]).toEqual([near, far])
	})
})

describe('whether the camera was moved since', () => {
	test('not by the frames that pass, nor by its clipping range', async () => {
		const view = await started('perspective')
		framePair(view, boxOf([-75, 0, -20], [75, 20, 20]))
		const moved = cameraMoved(view)
		view.camera.value.far *= 2
		for (let frame = 0; frame < 5; frame++) {
			view.controls.value.update()
		}
		expect(moved()).toBe(false)
	})

	test.each([
		['turned', (view) => view.camera.value.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.1)],
		['panned', (view) => { view.camera.value.position.x += 1; view.controls.value.target.x += 1 }],
		['zoomed', (view) => { view.camera.value.zoom *= 1.1 }],
		['changed for the other projection', (view) => view.toggleCameraProjection()],
	])('%s', async (_, move) => {
		const view = await started('perspective')
		framePair(view, boxOf([-75, 0, -20], [75, 20, 20]))
		const moved = cameraMoved(view)
		move(view)
		expect(moved()).toBe(true)
	})
})
