/**
 * A touch hold: a finger kept down and still for a moment. Parts uses it to start choosing
 * several rows on a touch screen, which has no Ctrl or Shift. A mouse or pen is never held,
 * a finger that moves further than `slop` is scrolling, and the click the browser may send
 * when a held finger lifts is handed back once through `takeClick()`, so it does not undo
 * what the hold did.
 *
 * @param {object} options - How long, how still, and what to do
 * @param {number} [options.delay] - How long the finger is held, in milliseconds
 * @param {number} [options.slop] - How far it may move and still be held, in pixels
 * @param {(payload: string) => void} options.onPress - Called with `down`'s payload when held
 * @return {{
 *   down: (event: PointerEvent, payload: string) => void,
 *   move: (event: PointerEvent) => void,
 *   up: (event: PointerEvent) => void,
 *   cancel: () => void,
 *   now: () => void,
 *   held: () => boolean,
 *   takeClick: () => boolean,
 * }} The handlers: `down` on pointerdown, `move` on pointermove, `up` on pointerup,
 *   `cancel` on pointercancel and scroll; `now` on the row's contextmenu, which is the browser's own
 *   hold (Android Chrome's comes before ours, and sends no click after it); `held` while a
 *   touch is down; `takeClick` true once after a hold
 */
export function useLongPress({ delay = 500, slop = 10, onPress }) {
	let timer = null
	let start = null
	let pressed = false
	let held = null

	const stop = () => {
		clearTimeout(timer)
		timer = null
	}
	const fire = () => {
		stop()
		pressed = true
		onPress(held)
	}

	return {
		down(event, payload) {
			stop()
			start = null
			pressed = false
			if (event.pointerType !== 'touch') {
				return
			}
			start = { x: event.clientX, y: event.clientY, at: event.timeStamp }
			held = payload
			timer = setTimeout(fire, delay)
		},
		move(event) {
			if (timer !== null && Math.hypot(event.clientX - start.x, event.clientY - start.y) > slop) {
				stop()
				start = null
			}
		},
		up(event) {
			// A page busy drawing hears of the finger lifting before the timer has had its turn
			if (timer !== null && event.timeStamp - start.at >= delay) {
				fire()
			}
			stop()
			start = null
		},
		cancel() {
			stop()
			start = null
		},
		now() {
			if (timer !== null) {
				fire()
			}
		},
		held() {
			return start !== null
		},
		takeClick() {
			const taken = pressed
			pressed = false
			return taken
		},
	}
}
