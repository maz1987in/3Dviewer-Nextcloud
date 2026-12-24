/**
 * @jest-environment jsdom
 *
 * When a viewer's loop draws: every frame while something moves or someone is at it, and a
 * few times a second once the picture has stood still for a while.
 */
import * as THREE from 'three'
import { createIdleDrawing } from '../../../src/utils/idleDrawing.js'

/** A loop at 60 Hz over a clock of its own; counts what it draws. */
function loop({ busy = () => false, onFrame = () => {} } = {}) {
	const camera = new THREE.PerspectiveCamera()
	camera.position.set(0, 0, 10)
	let time = 1000
	const pace = createIdleDrawing({ target: window, now: () => time })
	const run = (seconds) => {
		let drawn = 0
		for (let i = 0; i < seconds * 60; i++) {
			time += 1000 / 60
			if (pace.skips(time, busy())) continue
			onFrame(camera)
			camera.updateMatrixWorld()
			pace.drew(time, camera)
			drawn++
		}
		return drawn / seconds
	}
	return { pace, camera, run }
}

const loops = []
const started = (options) => {
	const made = loop(options)
	loops.push(made)
	return made
}
afterEach(() => { loops.splice(0).forEach(({ pace }) => pace.dispose()) })

it('draws a still picture four times a second after a while, and says it is idle', () => {
	const { pace, run } = started()
	expect(run(1)).toBeCloseTo(60)
	expect(pace.idle).toBe(false)
	run(2)
	expect(pace.idle).toBe(true)
	expect(run(10)).toBeGreaterThanOrEqual(3.5)
	expect(run(10)).toBeLessThanOrEqual(4.5)
})

it.each(['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchmove', 'input', 'resize'])('draws every frame again from the next one after a %s', (type) => {
	const { pace, run } = started()
	run(5)
	document.body.dispatchEvent(new Event(type, { bubbles: true }))
	if (type === 'resize') window.dispatchEvent(new Event(type))
	expect(run(1)).toBeCloseTo(60)
	expect(pace.idle).toBe(false)
})

it('hears a press whose event is stopped on its way, as the toolbar\'s are', () => {
	const { run } = started()
	run(5)
	const button = document.body.appendChild(document.createElement('button'))
	button.addEventListener('pointerdown', (event) => event.stopPropagation())
	button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
	expect(run(1)).toBeCloseTo(60)
	button.remove()
})

it('keeps drawing while the camera moves by itself: damping, a flight to a view, auto-rotate', () => {
	let speed = 0.01
	const { camera, run } = started({ onFrame: (view) => { view.position.x += speed } })
	expect(run(5)).toBeCloseTo(60)
	speed = 0
	run(3)
	expect(run(4)).toBeLessThan(5)
	// Started by a link or a script, with no event: seen at the next of the slow frames
	speed = 0.01
	expect(run(4)).toBeGreaterThan(55)
	// and a zoom of an orthographic camera moves nothing but its projection
	speed = 0
	run(5)
	camera.fov = 20
	camera.updateProjectionMatrix()
	expect(run(1)).toBeGreaterThan(40)
})

it('takes a camera moved by rounding alone as standing still', () => {
	let sign = 1
	const { run } = started({ onFrame: (view) => { view.position.x += (sign = -sign) * 1e-9 } })
	run(3)
	expect(run(4)).toBeLessThan(5)
})

it('keeps drawing while the viewer says something moves: an animation, a splat being sorted', () => {
	let playing = true
	const { run } = started({ busy: () => playing })
	expect(run(10)).toBeCloseTo(60)
	playing = false
	expect(run(1)).toBeCloseTo(60)
	run(3)
	expect(run(4)).toBeLessThan(5)
})

it('lets go of the page when disposed', () => {
	const { pace, run } = started()
	run(5)
	pace.dispose()
	document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
	expect(run(4)).toBeLessThan(5)
})
