/**
 * What the controllers in the person's hands ask for, from stand-ins for the input sources
 * a headset gives: `xr-standard` gamepads, whose axes 2 and 3 are the thumbstick and whose
 * button 5 is B or Y. No real controller was used.
 */
import { createControllers } from '../../../src/xr/vrControllers.js'

/** A controller with a thumbstick, as a Quest's: trigger, grip, no touchpad, stick, A or X, B or Y. */
function controller(handedness, { x = 0, y = 0, leave = false } = {}) {
	const buttons = Array.from({ length: 6 }, () => ({ pressed: false }))
	buttons[5].pressed = leave
	return { handedness, gamepad: { mapping: 'xr-standard', axes: [0, 0, x, y], buttons } }
}

/** A controller with a touchpad and neither stick nor B, as a Vive's wand. */
function wand(handedness, { x = 0, y = 0, pressed = false } = {}) {
	return { handedness, gamepad: { mapping: 'xr-standard', axes: [x, y], buttons: [{ pressed: false }, { pressed: false }, { pressed }] } }
}

/** A tracked hand: a pinch, and no stick. */
const hand = (handedness) => ({ handedness, hand: new Map(), gamepad: { mapping: 'xr-standard', axes: [0, 0, 0, 0], buttons: [{ pressed: true }] } })

const STILL = { forward: 0, right: 0, turn: 0, leave: false }

describe('createControllers', () => {
	it('moves with the left stick and turns with the right', () => {
		const read = createControllers()
		expect(read([controller('left', { x: 1, y: 0 }), controller('right')])).toEqual({ ...STILL, right: 1 })
		// Forward is -1 on a stick
		expect(read([controller('right'), controller('left', { y: -1 })])).toEqual({ ...STILL, forward: 1 })
		expect(read([controller('left'), controller('right', { x: 1, y: -1 })])).toEqual({ ...STILL, turn: 1 })
	})

	it('moves and turns with the one stick there is', () => {
		const read = createControllers()
		expect(read([controller('right', { y: 1 })])).toEqual({ ...STILL, forward: -1 })
		expect(read([controller('right', { x: -1 })])).toEqual({ ...STILL, turn: -1 })
	})

	it('turns once for each push of the stick, however long it is held', () => {
		const read = createControllers()
		const turns = [0, 0.5, 0.9, 1, 0.6, 0.9, 0.1, 0.9, -0.9].map((x) => read([controller('left'), controller('right', { x })]).turn)
		expect(turns).toEqual([0, 0, 1, 0, 0, 0, 0, 1, -1])
	})

	it('does not drift on a stick that does not rest at its middle, and starts slowly past that', () => {
		const read = createControllers()
		expect(read([controller('left', { x: 0.1, y: -0.12 }), controller('right')])).toEqual(STILL)
		const { forward } = read([controller('left', { y: -0.2 }), controller('right')])
		expect(forward).toBeGreaterThan(0)
		expect(forward).toBeLessThan(0.1)
	})

	it('goes no faster when the stick is pushed into a corner', () => {
		const { forward, right } = createControllers()([controller('left', { x: 1, y: -1 }), controller('right')])
		expect(Math.hypot(forward, right)).toBeCloseTo(1, 9)
	})

	it('takes a touchpad for a stick only while it is pressed', () => {
		const read = createControllers()
		expect(read([wand('left', { y: -1 }), wand('right')])).toEqual(STILL)
		expect(read([wand('left', { y: -1, pressed: true }), wand('right')]).forward).toBe(1)
	})

	it('leaves on a press of B or Y, once, and not for one held since before VR', () => {
		const read = createControllers()
		const leaves = [true, false, true, true].map((leave) => read([controller('left', { leave }), controller('right')]).leave)
		expect(leaves).toEqual([false, false, true, false])
	})

	it('asks for nothing with hands, no controllers, or one the browser does not know the buttons of', () => {
		const read = createControllers()
		const unknown = controller('right', { x: 1, y: 1 })
		unknown.gamepad.mapping = ''
		for (const sources of [[], [hand('left'), hand('right')], [unknown], [{ handedness: 'none' }], undefined]) {
			expect(read(sources)).toEqual(STILL)
			expect(read.has).toEqual({ sticks: 0, leave: false })
		}
	})

	it('says what the controllers in hand can do, for the sign', () => {
		const read = createControllers()
		read([controller('left'), controller('right')])
		expect(read.has).toEqual({ sticks: 2, leave: true })
		read([controller('left')])
		expect(read.has).toEqual({ sticks: 1, leave: true })
		read([wand('left'), wand('right')])
		expect(read.has).toEqual({ sticks: 2, leave: false })
		read([controller('left'), hand('right')])
		expect(read.has).toEqual({ sticks: 1, leave: true })
	})
})
