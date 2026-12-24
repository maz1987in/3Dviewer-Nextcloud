/**
 * The light viewer's keys (viewKeys.js) on three.js's own OrbitControls.
 */
import { PerspectiveCamera } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { steerAsDrawing } from '../../../src/drawings/drawingControls.js'
import { steerByKey } from '../../../src/utils/viewKeys.js'

function setUp() {
	const element = document.createElement('div')
	Object.defineProperties(element, { clientHeight: { value: 400 }, clientWidth: { value: 800 } })
	const camera = new PerspectiveCamera(50, 2, 1, 10000)
	camera.position.set(0, 0, 100)
	const controls = new OrbitControls(camera, element)
	const fit = jest.fn()
	const press = (key, modifiers = {}) => steerByKey(new KeyboardEvent('keydown', { key, ...modifiers }), controls, fit)
	return { camera, controls, fit, press }
}

it.each([
	['ArrowLeft', 'x', 1],
	['ArrowRight', 'x', -1],
	['ArrowUp', 'y', -1],
	['ArrowDown', 'y', 1],
])('%s turns the model as a drag that way does', (key, axis, sign) => {
	const { camera, controls, press } = setUp()
	expect(press(key)).toBe(true)
	expect(Math.sign(camera.position[axis])).toBe(sign)
	expect(camera.position.length()).toBeCloseTo(100, 6)
	expect(controls.target.length()).toBe(0)
})

it('Shift and an arrow slide a model, and an arrow alone a drawing', () => {
	const model = setUp()
	model.press('ArrowLeft', { shiftKey: true })
	expect(model.controls.target.x).toBeGreaterThan(0)
	expect(model.camera.position.x).toBeCloseTo(model.controls.target.x, 6)

	const drawing = setUp()
	steerAsDrawing(drawing.controls, 0)
	drawing.press('ArrowLeft')
	expect(drawing.controls.target.x).toBeCloseTo(model.controls.target.x, 6)
})

it('+ and = come closer, - goes back, and Home fits', () => {
	const { camera, fit, press } = setUp()
	press('+')
	press('=')
	expect(camera.position.z).toBeCloseTo(81, 6)
	press('-')
	press('-')
	expect(camera.position.z).toBeCloseTo(100, 6)
	expect(press('Home')).toBe(true)
	expect(fit).toHaveBeenCalledTimes(1)
})

it('leaves every other key, and the browser\'s own shortcuts, alone', () => {
	const { camera, fit, press } = setUp()
	const before = camera.position.clone()
	for (const key of ['Tab', 'Escape', 'Enter', ' ', 'a', 'toString']) {
		expect(press(key)).toBe(false)
	}
	expect(press('+', { ctrlKey: true })).toBe(false)
	expect(press('-', { metaKey: true })).toBe(false)
	expect(press('ArrowLeft', { altKey: true })).toBe(false)
	expect(camera.position.distanceTo(before)).toBe(0)
	expect(fit).not.toHaveBeenCalled()
})
