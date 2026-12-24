/**
 * Walking: the keys and the pointer move and turn a real camera held by real orbit controls,
 * and the controls orbit again afterwards.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createWalker } from '../../../src/walk/walker.js'

const LETTERS = { w: 'forward', a: 'left', s: 'back', d: 'right', q: 'down', e: 'up' }
const canvases = []
const ends = jest.fn()
let walker = null

/**
 * A 20 m house, seen from 4 m in front of its middle, inside it
 *
 * @param {object} [options] - Options
 * @param {number[]} [options.from] - Where the camera is
 * @param {object} [options.letters] - The way each letter goes
 */
const start = ({ from = [0, 2, 4], letters = LETTERS } = {}) => {
	const element = document.createElement('div')
	Object.defineProperties(element, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } })
	// jsdom has no pointer capture
	Object.assign(element, { setPointerCapture() {}, releasePointerCapture() {} })
	document.body.appendChild(element)
	canvases.push(element)
	const camera = new THREE.PerspectiveCamera(75, 1.25, 0.3, 3000)
	camera.position.set(...from)
	const controls = new OrbitControls(camera, element)
	controls.enableDamping = true
	controls.target.set(0, 2, 0)
	controls.update()
	walker = createWalker({
		camera,
		controls,
		element,
		box: new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 6, 10)),
		millimetresPerUnit: 1000,
		letters,
		onEnd: ends,
	})
	return { camera, controls, element }
}

const key = (type, letter, options = {}, target = document.body) => {
	const event = new KeyboardEvent(type, { key: letter, code: `Key${letter.toUpperCase()}`, bubbles: true, cancelable: true, ...options })
	target.dispatchEvent(event)
	return event
}
const pointer = (element, type, x, y, options = {}) => {
	const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true })
	Object.defineProperties(event, { pointerId: { value: options.id ?? 1 }, pointerType: { value: options.type ?? 'mouse' }, button: { value: options.button ?? 0 } })
	element.dispatchEvent(event)
	return event
}
/** Frames as the viewer's loop draws them: walk, then the controls' own update */
const frames = (controls, seconds, count = 10) => {
	for (let i = 0; i < count; i++) {
		walker?.frame(seconds / count)
		controls.update()
	}
}
const looking = (camera) => camera.getWorldDirection(new THREE.Vector3())

afterEach(() => {
	walker?.leave()
	walker = null
	ends.mockClear()
	canvases.splice(0).forEach((element) => element.remove())
	document.body.innerHTML = ''
})

describe('keys', () => {
	it.each([
		['w', [0, 0, -1]], ['s', [0, 0, 1]], ['a', [-1, 0, 0]], ['d', [1, 0, 0]], ['q', [0, -1, 0]], ['e', [0, 1, 0]],
		['ArrowUp', [0, 0, -1]], ['ArrowDown', [0, 0, 1]], ['ArrowLeft', [-1, 0, 0]], ['ArrowRight', [1, 0, 0]],
	])('%s moves the camera that way, 2 m in a second, until it is let go', (letter, way) => {
		const { camera, controls } = start()
		const code = letter.length === 1 ? {} : { code: letter }
		key('keydown', letter, code)
		expect(walker.moving).toBe(true)
		frames(controls, 1)
		const at = camera.position.toArray()
		way.forEach((v, i) => expect(at[i]).toBeCloseTo([0, 2, 4][i] + v * 2, 3))
		expect(looking(camera).z).toBeCloseTo(-1)

		key('keyup', letter, code)
		expect(walker.moving).toBe(false)
		frames(controls, 1)
		camera.position.toArray().forEach((v, i) => expect(v).toBeCloseTo(at[i], 6))
	})

	it('W goes the way one looks, up and down too, and D stays level', () => {
		const { camera, controls, element } = start()
		pointer(element, 'pointerdown', 500, 400)
		pointer(element, 'pointermove', 500, 550)
		pointer(element, 'pointerup', 500, 550)
		const direction = looking(camera)
		expect(direction.y).toBeGreaterThan(0.2)
		key('keydown', 'w')
		frames(controls, 1)
		key('keyup', 'w')
		const moved = camera.position.clone().sub(new THREE.Vector3(0, 2, 4))
		expect(moved.clone().normalize().distanceTo(direction)).toBeLessThan(1e-6)
		const height = camera.position.y
		key('keydown', 'd')
		frames(controls, 1)
		expect(camera.position.y).toBeCloseTo(height, 6)
	})

	it('Shift is faster, two keys are no faster than one, and the speed can be changed', () => {
		const { camera, controls } = start()
		const went = (seconds = 1) => {
			const from = camera.position.clone()
			frames(controls, seconds)
			return camera.position.distanceTo(from)
		}
		key('keydown', 'w')
		key('keydown', 'd')
		expect(went()).toBeCloseTo(2, 3)
		key('keyup', 'd')
		key('keydown', 'Shift', { code: 'ShiftLeft', shiftKey: true })
		expect(went()).toBeCloseTo(6, 3)
		key('keyup', 'Shift', { code: 'ShiftLeft' })
		walker.setRate(0.5)
		expect(went()).toBeCloseTo(1, 3)
	})

	it('go before the tools\' shortcuts, which get every other key', () => {
		start()
		const shortcuts = jest.fn()
		window.addEventListener('keydown', shortcuts)
		expect(key('keydown', 's').defaultPrevented).toBe(true)
		expect(shortcuts).not.toHaveBeenCalled()
		key('keydown', 'm')
		expect(shortcuts).toHaveBeenCalledTimes(1)
		walker.leave()
		key('keydown', 's')
		expect(shortcuts).toHaveBeenCalledTimes(2)
		window.removeEventListener('keydown', shortcuts)
	})

	it('are left alone while typing, in a dialog, with a modifier, and in a list that uses the arrows', () => {
		start()
		document.body.insertAdjacentHTML('beforeend', '<input id="field"><div role="tree"><button id="row"></button></div>')
		key('keydown', 'w', {}, document.getElementById('field'))
		key('keydown', 'Escape', { code: 'Escape' }, document.getElementById('field'))
		key('keydown', 's', { ctrlKey: true })
		key('keydown', 'ArrowDown', { code: 'ArrowDown' }, document.getElementById('row'))
		expect(walker.moving).toBe(false)
		document.body.insertAdjacentHTML('beforeend', '<div aria-modal="true"></div>')
		key('keydown', 'w')
		key('keydown', 'Escape', { code: 'Escape' })
		expect(walker.moving).toBe(false)
		expect(ends).not.toHaveBeenCalled()
	})

	it('are the letters on the keys, and their places where the keyboard has no Latin letters', () => {
		start()
		// Russian
		key('keydown', 'ц', { code: 'KeyW' })
		expect(walker.pressed('forward')).toBe(true)
		key('keyup', 'ц', { code: 'KeyW' })
		expect(walker.moving).toBe(false)
	})

	it('are the keys the card shows on another keyboard, with Shift too', () => {
		start({ letters: { z: 'forward', q: 'left', s: 'back', d: 'right', a: 'down', e: 'up' } })
		key('keydown', 'q', { code: 'KeyA' })
		expect(walker.pressed('left')).toBe(true)
		expect(walker.pressed('down')).toBe(false)
		key('keyup', 'q', { code: 'KeyA' })
		key('keydown', 'Z', { code: 'KeyW', shiftKey: true })
		expect(walker.pressed('forward')).toBe(true)
		key('keyup', 'Z', { code: 'KeyW' })
		// The W down there has no use here
		key('keydown', 'w', { code: 'KeyZ' })
		expect(walker.moving).toBe(false)
	})

	it('a key held as the window loses the focus does not go on walking', () => {
		start()
		key('keydown', 'w')
		window.dispatchEvent(new Event('blur'))
		expect(walker.moving).toBe(false)
	})

	it('Escape leaves', () => {
		start()
		key('keydown', 'Escape', { code: 'Escape' })
		expect(ends).toHaveBeenCalledTimes(1)
	})
})

describe('the pointer', () => {
	it('a drag turns the view from where one stands, and the model goes with the pointer', () => {
		const { camera, controls, element } = start()
		pointer(element, 'pointerdown', 500, 400)
		pointer(element, 'pointermove', 600, 400)
		frames(controls, 0.1)
		pointer(element, 'pointerup', 600, 400)
		pointer(element, 'pointermove', 900, 400)
		frames(controls, 0.1)
		expect(camera.position.distanceTo(new THREE.Vector3(0, 2, 4))).toBeLessThan(1e-6)
		// Dragged right, one looks left: a tenth of the canvas is a tenth of half a turn
		expect(looking(camera).x).toBeCloseTo(-Math.sin(Math.PI / 10), 4)
	})

	it('never past straight up or down', () => {
		const { camera, controls, element } = start()
		pointer(element, 'pointerdown', 500, 0)
		pointer(element, 'pointermove', 500, 5000)
		frames(controls, 0.1)
		expect(looking(camera).y).toBeGreaterThan(0.9)
		expect(looking(camera).z).toBeLessThan(0)
	})

	it('the other mouse buttons do not turn it', () => {
		const { camera, element } = start()
		pointer(element, 'pointerdown', 500, 400, { button: 2 })
		pointer(element, 'pointermove', 700, 400)
		expect(looking(camera).x).toBeCloseTo(0)
	})

	it('two fingers move: down is forward, apart is forward, and sideways takes the model along', () => {
		const { camera, controls, element } = start()
		const finger = (id) => ({ id, type: 'touch' })
		pointer(element, 'pointerdown', 400, 400, finger(1))
		pointer(element, 'pointerdown', 600, 400, finger(2))
		pointer(element, 'pointermove', 400, 500, finger(1))
		pointer(element, 'pointermove', 600, 500, finger(2))
		frames(controls, 0.1)
		const nearer = camera.position.z
		expect(nearer).toBeLessThan(3.5)
		expect(looking(camera).x).toBeCloseTo(0)

		pointer(element, 'pointermove', 700, 500, finger(2))
		frames(controls, 0.1)
		expect(camera.position.z).toBeLessThan(nearer)

		const { x } = camera.position
		pointer(element, 'pointermove', 500, 500, finger(1))
		pointer(element, 'pointermove', 800, 500, finger(2))
		frames(controls, 0.1)
		expect(camera.position.x).toBeLessThan(x)

		// One finger left looks around, from where it is
		pointer(element, 'pointercancel', 800, 500, finger(2))
		const at = camera.position.clone()
		pointer(element, 'pointermove', 400, 500, finger(1))
		frames(controls, 0.1)
		expect(camera.position.distanceTo(at)).toBeLessThan(1e-6)
		expect(looking(camera).x).toBeGreaterThan(0.2)
	})

	it('the wheel takes a step, forward and back', () => {
		const { camera, controls, element } = start()
		const wheel = (deltaY) => {
			const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
			element.dispatchEvent(event)
			frames(controls, 0.1)
			return event
		}
		expect(wheel(-100).defaultPrevented).toBe(true)
		expect(camera.position.z).toBeLessThan(3.6)
		wheel(100)
		expect(camera.position.z).toBeCloseTo(4, 5)
	})
})

describe('the buttons of the card', () => {
	it('move while they are held, and one press by the keyboard is a step', () => {
		const { camera, controls } = start()
		walker.press('forward')
		frames(controls, 1)
		walker.release('forward')
		frames(controls, 1)
		expect(camera.position.z).toBeCloseTo(2, 3)
		walker.step('back')
		frames(controls, 0.1)
		expect(camera.position.z).toBeGreaterThan(2.4)
	})
})

describe('the way in', () => {
	it('is quick from far outside, and slows to a walk at the model', () => {
		const { camera, controls } = start({ from: [0, 2, 60] })
		key('keydown', 'w')
		frames(controls, 1, 60)
		expect(camera.position.z).toBeLessThan(40)
		frames(controls, 6, 360)
		expect(camera.position.z).toBeLessThan(11)
		const inside = camera.position.z
		frames(controls, 1, 60)
		expect(inside - camera.position.z).toBeLessThan(2.5)
	})
})

describe('leaving', () => {
	it('keeps the view, and a drag turns the model again, round a point a little ahead', () => {
		const { camera, controls, element } = start()
		key('keydown', 'w')
		frames(controls, 1)
		walker.leave()
		walker = null
		expect(controls.enabled).toBe(true)
		const at = camera.position.clone()
		expect(at.distanceTo(controls.target)).toBeCloseTo(1, 5)
		frames(controls, 1)
		expect(camera.position.distanceTo(at)).toBeLessThan(1e-6)
		pointer(element, 'pointermove', 500, 400)
		controls.rotateLeft(0.5)
		controls.update()
		expect(camera.position.distanceTo(at)).toBeGreaterThan(0.01)
		expect(camera.position.distanceTo(controls.target)).toBeCloseTo(1, 5)
	})

	it('put back where it started, everything is as it was before', () => {
		const { camera, controls } = start({ from: [0, 5, 30] })
		const at = camera.position.clone()
		const looked = looking(camera)
		frames(controls, 1)
		walker.leave()
		controls.update()
		expect(controls.target.toArray()).toEqual([0, 2, 0])
		expect(camera.position.distanceTo(at)).toBeLessThan(1e-6)
		expect(looking(camera).distanceTo(looked)).toBeLessThan(1e-6)
	})

	it('outside the model, a drag turns it round its middle, as far as that is along the view', () => {
		const { camera, controls, element } = start({ from: [0, 3, 40] })
		walker.step('back')
		pointer(element, 'pointerdown', 500, 400)
		pointer(element, 'pointermove', 520, 400)
		pointer(element, 'pointerup', 520, 400)
		const at = camera.position.clone()
		const direction = looking(camera)
		walker.leave()
		controls.update()
		expect(camera.position.distanceTo(at)).toBeLessThan(1e-6)
		expect(looking(camera).distanceTo(direction)).toBeLessThan(1e-6)
		const middle = new THREE.Vector3(0, 3, 0)
		expect(controls.target.distanceTo(middle)).toBeLessThan(4)
		expect(controls.target.clone().sub(at).normalize().dot(direction)).toBeCloseTo(1, 6)
	})

	it('outside and turned away from the model, a drag turns round the point a little ahead', () => {
		const { camera, controls, element } = start({ from: [0, 3, 40] })
		pointer(element, 'pointerdown', 0, 400)
		pointer(element, 'pointermove', 1000, 400)
		walker.leave()
		expect(looking(camera).z).toBeCloseTo(1)
		expect(camera.position.distanceTo(controls.target)).toBeCloseTo(1, 5)
	})

	it('draws the model from wherever one has walked to, also after a link to a detail', () => {
		const { camera, controls } = start()
		walker.leave()
		camera.far = 17
		walker = createWalker({ camera, controls, element: controls.domElement, box: new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 6, 10)), millimetresPerUnit: 1000, letters: LETTERS, onEnd: ends })
		expect(camera.far).toBe(2000)
		expect(camera.projectionMatrix.elements[14]).toBeCloseTo(-2 * camera.far * camera.near / (camera.far - camera.near), 6)
	})

	it('draws walls 10 cm away while walking and after, as the view does not change', () => {
		const { camera } = start()
		expect(camera.near).toBeLessThanOrEqual(0.1)
		walker.leave()
		expect(camera.near).toBeLessThanOrEqual(0.1)
		expect(camera.far).toBe(3000)
	})

	it('anything else that moves the camera ends it, and is left where it put it', () => {
		const { camera, controls } = start()
		key('keydown', 'w')
		frames(controls, 0.5)
		camera.position.set(30, 20, 30)
		controls.target.set(0, 3, 0)
		controls.update()
		walker.frame(0.1)
		expect(ends).toHaveBeenCalledTimes(1)
		walker.leave()
		expect(camera.position.x).toBeCloseTo(30)
		expect(controls.target.toArray()).toEqual([0, 3, 0])
		expect(controls.enabled).toBe(true)
	})

	it('a glide under way as it starts does not end it', () => {
		const { controls } = start()
		walker.leave()
		controls.rotateLeft(0.5)
		controls.update()
		walker = createWalker({ camera: controls.object, controls, element: controls.domElement, box: new THREE.Box3(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 6, 10)), millimetresPerUnit: 1000, letters: LETTERS, onEnd: ends })
		frames(controls, 1)
		expect(ends).not.toHaveBeenCalled()
	})
})
