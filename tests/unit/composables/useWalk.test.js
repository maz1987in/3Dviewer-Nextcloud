/**
 * Walk in the viewer: when it is offered, started and left, and what ends it.
 */
import * as THREE from 'three'
import { nextTick, ref, shallowRef } from 'vue'
import { useWalk } from '../../../src/composables/useWalk.js'
import { useCamera } from '../../../src/composables/useCamera.js'

jest.mock('@nextcloud/router', () => ({ imagePath: (app, file) => `/${app}/${file}` }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const house = (size = 20) => {
	const root = new THREE.Group()
	root.add(new THREE.Mesh(new THREE.BoxGeometry(size, 6, size)))
	root.updateMatrixWorld(true)
	return root
}

const viewer = async (model = house()) => {
	const camera = useCamera()
	camera.initCamera(1280, 720)
	await camera.setupControls({ domElement: document.createElement('canvas') })
	const modelRoot = shallowRef(model)
	const millimetresPerUnit = ref(1000)
	const comparing = ref(false)
	const busy = ref(false)
	if (model) camera.fitCameraToObject(model)
	const notify = jest.fn()
	const walk = useWalk({ camera, modelRoot, millimetresPerUnit, isComparing: () => comparing.value, isBusy: () => busy.value, notify, t: (app, text) => text })
	return { camera, modelRoot, millimetresPerUnit, comparing, busy, walk, notify }
}

let shown
afterEach(() => shown?.walk.stop())

it('is offered for a house, and once a unit makes a model one, but not while comparing', async () => {
	shown = await viewer()
	const { walk, millimetresPerUnit, comparing } = shown
	expect(walk.offered.value).toBe(true)
	millimetresPerUnit.value = 1
	expect(walk.offered.value).toBe(false)
	millimetresPerUnit.value = 1000
	comparing.value = true
	expect(walk.offered.value).toBe(false)
})

it('starts from where the camera is, and pressed again gives the orbit controls back', async () => {
	shown = await viewer()
	const { walk, camera } = shown
	const at = camera.camera.value.position.clone()
	await walk.toggle()
	expect(walk.active.value).toBe(true)
	expect(camera.controls.value.enabled).toBe(false)
	walk.walker.value.press('forward')
	expect(walk.moving()).toBe(true)
	walk.frame(0.5)
	expect(camera.camera.value.position.distanceTo(at)).toBeGreaterThan(0.5)

	await walk.toggle()
	expect(walk.active.value).toBe(false)
	expect(walk.moving()).toBe(false)
	expect(camera.controls.value.enabled).toBe(true)
	// The 3D controller turns the model round the point ahead too, not back to the middle
	expect(camera.getModelCenter().distanceTo(camera.controls.value.target)).toBeCloseTo(0)
})

it.each([
	['another tool that needs the camera', (view) => { view.busy.value = true }],
	['a comparison', (view) => { view.comparing.value = true }],
	['another model', (view) => { view.modelRoot.value = house(30) }],
	['no model', (view) => { view.modelRoot.value = null }],
])('%s ends it', async (_, change) => {
	shown = await viewer()
	await shown.walk.toggle()
	change(shown)
	await nextTick()
	expect(shown.walk.active.value).toBe(false)
	expect(shown.camera.controls.value.enabled).toBe(true)
})

it('Reset view ends it, and shows the whole model as it does otherwise', async () => {
	shown = await viewer()
	const { walk, camera } = shown
	const opening = camera.camera.value.position.clone()
	const { near } = camera.camera.value
	await walk.toggle()
	walk.walker.value.step('forward')
	camera.resetView()
	walk.frame(0.1)
	expect(walk.active.value).toBe(false)
	expect(camera.camera.value.position.distanceTo(opening)).toBeCloseTo(0, 5)
	expect(camera.camera.value.near).toBeCloseTo(near)
	expect(camera.controls.value.target.y).toBeCloseTo(0, 5)
})

it('does not start for a model left while it loaded, nor once it was pressed again', async () => {
	shown = await viewer()
	const { walk, modelRoot } = shown
	const starting = walk.toggle()
	modelRoot.value = house(40)
	await starting
	expect(walk.active.value).toBe(false)
	await Promise.all([walk.toggle(), walk.toggle()])
	expect(walk.active.value).toBe(false)
})

it('says so when it could not start, and can be started again', async () => {
	shown = await viewer()
	const { walk, notify, camera } = shown
	const { controls } = camera
	const working = controls.value
	// Stands for a chunk that did not arrive: both fail before anything has started
	controls.value = null
	await walk.toggle()
	expect(walk.active.value).toBe(false)
	expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
	controls.value = working
	await walk.toggle()
	expect(walk.active.value).toBe(true)
})
