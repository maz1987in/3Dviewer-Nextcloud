/**
 * A drawing is slid and never tilted (drawingControls.js), on three.js's own OrbitControls:
 * what it does with its target when it zooms to the pointer is what these steps answer.
 */
import { MOUSE, OrthographicCamera, PerspectiveCamera, TOUCH } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { steerAsDrawing, steerAsModel, steersDrawing, stopGliding } from '../../../src/drawings/drawingControls.js'

const PLANE = 3

function setUp(camera = new PerspectiveCamera(50, 2, 1, 10000)) {
	const element = document.createElement('div')
	element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 400 })
	Object.defineProperties(element, { clientHeight: { value: 400 }, clientWidth: { value: 800 } })
	camera.position.set(10, 20, PLANE + 100)
	const controls = new OrbitControls(camera, element)
	controls.target.set(10, 20, PLANE)
	controls.update()
	return { camera, controls, element }
}
const wheel = (element, deltaY, clientX, clientY) => element.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX, clientY, cancelable: true }))
/** Where the ray through a place on the element meets the sheet */
function under(camera, clientX, clientY) {
	camera.updateMatrixWorld()
	const point = camera.position.clone().set(clientX / 400 - 1, 1 - clientY / 200, 0.5).unproject(camera)
	if (camera.isOrthographicCamera) {
		return [point.x, point.y]
	}
	const ray = point.sub(camera.position)
	const at = camera.position.clone().addScaledVector(ray, (PLANE - camera.position.z) / ray.z)
	return [at.x, at.y]
}
const expectFacing = (camera, controls) => {
	const ahead = camera.position.clone().set(0, 0, -1).applyQuaternion(camera.quaternion)
	expect(ahead.x).toBeCloseTo(0, 6)
	expect(ahead.y).toBeCloseTo(0, 6)
	expect(ahead.z).toBeCloseTo(-1, 6)
	expect(controls.target.z).toBeCloseTo(PLANE, 6)
	expect(camera.position.x).toBeCloseTo(controls.target.x, 6)
	expect(camera.position.y).toBeCloseTo(controls.target.y, 6)
}

it('gives a drag, and one finger, to sliding, and a model its turning back', () => {
	const { controls } = setUp()
	steerAsDrawing(controls, PLANE)
	expect(controls).toMatchObject({ enableRotate: false, screenSpacePanning: true, zoomToCursor: true })
	expect(controls.mouseButtons.LEFT).toBe(MOUSE.PAN)
	expect(controls.touches.ONE).toBe(TOUCH.PAN)
	expect(steersDrawing(controls)).toBe(true)

	// Fitted again: what a model gets back is still what was there before the drawing
	steerAsDrawing(controls, PLANE)
	steerAsModel(controls)
	expect(controls).toMatchObject({ enableRotate: true, zoomToCursor: false })
	expect(controls.mouseButtons.LEFT).toBe(MOUSE.ROTATE)
	expect(controls.touches.ONE).toBe(TOUCH.ROTATE)
	expect(steersDrawing(controls)).toBe(false)
})

it.each([
	['perspective', () => new PerspectiveCamera(50, 2, 1, 10000)],
	['orthographic', () => new OrthographicCamera(-100, 100, 50, -50, 0.1, 10000)],
])('zooms on the point under the pointer without stopping short of the sheet (%s)', (_, make) => {
	const { camera, controls, element } = setUp(make())
	steerAsDrawing(controls, PLANE)
	const before = under(camera, 700, 60)

	for (let i = 0; i < 200; i++) {
		wheel(element, -100, 700, 60)
	}

	const after = under(camera, 700, 60)
	expect(after[0]).toBeCloseTo(before[0], 3)
	expect(after[1]).toBeCloseTo(before[1], 3)
	expectFacing(camera, controls)
	if (camera.isPerspectiveCamera) {
		const distance = camera.position.z - PLANE
		expect(distance).toBeGreaterThan(0)
		expect(distance).toBeLessThan(0.05)
		// What is drawn starts before the sheet
		expect(camera.near).toBeLessThan(distance)
	} else {
		expect(camera.zoom).toBeGreaterThan(1000)
	}
})

it.each([
	['from the side', [90, 60, 50]],
	['from behind', [10, 20, -97]],
])('puts a camera that something placed %s in front, as far away', (_, place) => {
	const { camera, controls } = setUp()
	steerAsDrawing(controls, PLANE)
	camera.position.set(...place)
	const distance = camera.position.distanceTo(controls.target)
	controls.update()

	expectFacing(camera, controls)
	expect(camera.position.z - PLANE).toBeCloseTo(distance, 6)
	expect(controls.target.x).toBeCloseTo(10, 6)
})

it('stops what a drag left gliding', () => {
	const { camera, controls } = setUp()
	controls.enableDamping = true
	controls._panOffset.set(5, 0, 0)
	stopGliding(controls)
	camera.position.set(0, 0, 50)
	controls.target.set(0, 0, 0)
	controls.update()

	expect(camera.position.x).toBe(0)
	expect(controls.enableDamping).toBe(true)
})
