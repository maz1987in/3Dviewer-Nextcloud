/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Walk: look around from where one stands, and move through a building, a scan or a splat.
 * Loaded when someone starts it (useWalk.js).
 *
 * The orbit controls stay, switched off, with their target kept a little ahead of the camera:
 * their own update then changes nothing, and what reads the camera and the target (links to a
 * view, bookmarks, the markers' size) needs to know nothing of this.
 */

import { Vector3 } from 'three'
import { stopGliding } from '../drawings/drawingControls.js'
import { isShortcutBlocked } from '../utils/toolShortcuts.js'
import { PLACES } from './letters.js'
import { paceFor } from './pace.js'

export { lettersHere } from './letters.js'

/** How far up and down one can look: straight up has no left and right */
const STEEPEST = Math.PI * 85 / 180
/** How much faster Shift is */
const RUN = 3
/** The seconds of walking a press of a button or a notch of the wheel is worth */
const STEP = 0.5
/** The seconds of walking two fingers drawn across the height of the view are worth */
const SWIPE = 4
/** What is added to a second's way for each unit one is outside the model */
const APPROACH = 0.7

const ARROWS = { ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right' }

/** What has a use of its own for the arrow keys while the focus is in it */
const TAKES_ARROWS = '[role="tree"], [role="menu"], [role="menubar"], [role="listbox"], [role="slider"], [role="radiogroup"], [role="tablist"], [role="grid"], [role="application"]'

/**
 * The way a key goes: by the letter on it, as the card shows them, and on a keyboard with no
 * Latin letters by its place.
 *
 * @param {KeyboardEvent} event - The press
 * @param {Object<string, string>} letters - The way each letter goes (letters.js)
 * @return {string|undefined} A direction, or undefined for a key Walk has no use for
 */
function directionOf(event, letters) {
	if (Object.hasOwn(ARROWS, event.key)) {
		return event.target?.closest?.(TAKES_ARROWS) ? undefined : ARROWS[event.key]
	}
	const letter = String(event.key || '').toLowerCase()
	if (Object.hasOwn(letters, letter)) {
		return letters[letter]
	}
	return /^[a-z]$/.test(letter) ? undefined : PLACES[event.code]
}

/**
 * Start walking from where the camera is.
 *
 * @param {object} options - Options
 * @param {THREE.PerspectiveCamera} options.camera - The camera
 * @param {object} options.controls - Its OrbitControls
 * @param {HTMLElement} options.element - The canvas
 * @param {THREE.Box3} options.box - Round the model
 * @param {number} options.millimetresPerUnit - Millimetres per scene unit
 * @param {Object<string, string>} options.letters - The way each letter goes (letters.js)
 * @param {function({moved: boolean}): void} options.onEnd - Called when it ended by itself: with
 *   Escape, or, `moved`, because something else has moved the camera
 * @return {{letters: Object<string, string>, frame: function(number): void, moving: boolean,
 *   pressed: function(string): boolean, press: function(string): void,
 *   release: function(string): void, step: function(string): void,
 *   setRate: function(number): void, leave: function(): void}} `frame` is told the seconds since
 *   the last one before each is drawn; `press`, `release` and `step` are the card's buttons
 */
export function createWalker({ camera, controls, element, box, millimetresPerUnit, letters, onEnd }) {
	const size = Math.max(...box.getSize(new Vector3()).toArray())
	const { speed, reach, near } = paceFor(size, millimetresPerUnit)
	let rate = 1
	let running = false
	let left = false

	// The keys held, each with its way, and the card's buttons held
	const keys = new Map()
	const buttons = new Set()
	const fingers = new Map()

	stopGliding(controls)
	controls.enabled = false
	// The fit, or a link to a detail, set both for its own distance
	camera.near = Math.min(camera.near, near)
	camera.far = Math.max(camera.far, size * 100)
	camera.updateProjectionMatrix()

	const ahead = controls.target.clone().sub(camera.position)
	let yaw = Math.atan2(-ahead.x, -ahead.z)
	let pitch = Math.atan2(ahead.y, Math.hypot(ahead.x, ahead.z))
	const forward = new Vector3()
	const sideways = new Vector3()
	const put = { position: new Vector3(), target: new Vector3() }
	const began = { position: camera.position.clone(), target: controls.target.clone(), forward: new Vector3() }

	/** Look the way one is turned, and note where that leaves the camera. */
	const look = () => {
		pitch = Math.min(Math.max(pitch, -STEEPEST), STEEPEST)
		forward.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
		sideways.set(Math.cos(yaw), 0, -Math.sin(yaw))
		controls.target.copy(camera.position).addScaledVector(forward, reach)
		camera.lookAt(controls.target)
		put.position.copy(camera.position)
		put.target.copy(controls.target)
	}
	look()
	began.forward.copy(forward)

	/** Whether something else has moved the camera since; the controls' update rounds a little. */
	const wasMoved = () => camera.position.distanceTo(put.position) > reach / 1000
		|| controls.target.distanceTo(put.target) > reach / 1000

	/** How far a second takes one here: faster out of the model, to come in from the opening view. */
	const pace = () => (speed + APPROACH * Math.min(box.distanceToPoint(camera.position), 2 * size)) * rate

	/**
	 * @param {number} on - Forward, in seconds of walking
	 * @param {number} aside - To the right
	 * @param {number} up - Up
	 */
	const go = (on, aside, up) => {
		if (left) {
			return
		}
		if (wasMoved()) {
			end(true)
			return
		}
		const way = pace()
		camera.position
			.addScaledVector(forward, on * way)
			.addScaledVector(sideways, aside * way)
		camera.position.y += up * way
		look()
	}

	const pressed = (direction) => buttons.has(direction) || [...keys.values()].includes(direction)
	const along = (one, other) => Number(pressed(one)) - Number(pressed(other))

	const onKeyDown = (event) => {
		// A Mac sends no keyup for a key let go while Cmd is held
		if (event.metaKey) {
			keys.clear()
		}
		if (isShortcutBlocked(event)) {
			return
		}
		running = event.shiftKey
		if (event.key === 'Escape') {
			event.stopPropagation()
			event.preventDefault()
			end(false)
			return
		}
		const direction = directionOf(event, letters)
		if (direction) {
			event.stopPropagation()
			event.preventDefault()
			keys.set(event.code || event.key, direction)
		}
	}
	const onKeyUp = (event) => {
		running = event.shiftKey
		keys.delete(event.code || event.key)
	}
	const letGo = () => {
		keys.clear()
		buttons.clear()
		fingers.clear()
		running = false
	}

	/** @return {{x: number, y: number, apart: number}} The middle of the fingers, and how far apart they are */
	const spread = () => {
		const [one, other] = fingers.values()
		return { x: (one.x + other.x) / 2, y: (one.y + other.y) / 2, apart: Math.hypot(one.x - other.x, one.y - other.y) }
	}

	const onPointerDown = (event) => {
		if (event.button > 0 || fingers.size === 2) {
			return
		}
		fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
		try {
			// A drag goes on over the panels, and ends wherever it is let go
			element.setPointerCapture?.(event.pointerId)
		} catch {
			// Let go already
		}
	}
	const onPointerMove = (event) => {
		const before = fingers.get(event.pointerId)
		if (!before) {
			return
		}
		const at = { x: event.clientX, y: event.clientY }
		if (fingers.size === 2) {
			const from = spread()
			fingers.set(event.pointerId, at)
			const to = spread()
			const second = SWIPE / element.clientHeight
			// The model goes with the fingers: drawn down or apart, it comes nearer
			go((to.y - from.y + to.apart - from.apart) * second, (from.x - to.x) * second, 0)
			return
		}
		fingers.set(event.pointerId, at)
		if (wasMoved()) {
			end(true)
			return
		}
		const turn = Math.PI / Math.max(element.clientWidth, element.clientHeight)
		yaw += (at.x - before.x) * turn
		pitch += (at.y - before.y) * turn
		look()
	}
	const onPointerUp = (event) => fingers.delete(event.pointerId)

	const onWheel = (event) => {
		event.preventDefault()
		// Lines and pages, where a browser counts in those, in pixels
		const pixels = event.deltaY * [1, 33, 300][event.deltaMode]
		go(-Math.min(Math.max(pixels / 100, -3), 3) * STEP, 0, 0)
	}
	// A long press is a finger held still, not a menu
	const onContextMenu = (event) => event.preventDefault()

	// The keys on their way down, before the tools' shortcuts, which wait for them to come up
	window.addEventListener('keydown', onKeyDown, true)
	window.addEventListener('keyup', onKeyUp, true)
	window.addEventListener('blur', letGo)
	const heard = { pointerdown: onPointerDown, pointermove: onPointerMove, pointerup: onPointerUp, pointercancel: onPointerUp, wheel: onWheel, contextmenu: onContextMenu }
	Object.entries(heard).forEach(([type, listener]) => element.addEventListener(type, listener, { passive: false }))

	/**
	 * What a drag turns round, and the wheel goes towards, from here on. The point a little ahead
	 * suits a room; from outside, the model would swing out of view round it.
	 */
	const turnRound = () => {
		if (camera.position.distanceTo(began.position) < reach / 1000 && forward.distanceTo(began.forward) < 1e-3) {
			controls.target.copy(began.target)
			return
		}
		const middle = box.getCenter(new Vector3()).sub(camera.position).dot(forward)
		if (!box.containsPoint(camera.position) && middle > reach) {
			controls.target.copy(camera.position).addScaledVector(forward, middle)
		}
	}

	const leave = () => {
		if (left) {
			return
		}
		left = true
		if (!wasMoved()) {
			turnRound()
		}
		letGo()
		window.removeEventListener('keydown', onKeyDown, true)
		window.removeEventListener('keyup', onKeyUp, true)
		window.removeEventListener('blur', letGo)
		Object.entries(heard).forEach(([type, listener]) => element.removeEventListener(type, listener))
		controls.enabled = true
	}
	/**
	 * Ended from in here: whoever started it is told.
	 *
	 * @param {boolean} moved - Whether something else has moved the camera
	 */
	function end(moved) {
		leave()
		onEnd({ moved })
	}

	return {
		get moving() {
			return keys.size > 0 || buttons.size > 0
		},
		letters,
		pressed,
		press: (direction) => buttons.add(direction),
		release: (direction) => buttons.delete(direction),
		step: (direction) => go(...({
			forward: [STEP, 0, 0],
			back: [-STEP, 0, 0],
			left: [0, -STEP, 0],
			right: [0, STEP, 0],
			down: [0, 0, -STEP],
			up: [0, 0, STEP],
		})[direction]),
		setRate(value) {
			rate = value
		},
		frame(seconds) {
			const ways = [along('forward', 'back'), along('right', 'left'), along('up', 'down')]
			// Two ways at once are no faster than one
			const share = seconds * (running ? RUN : 1) / Math.max(1, Math.hypot(...ways))
			go(...ways.map((way) => way * share))
		},
		leave,
	}
}
