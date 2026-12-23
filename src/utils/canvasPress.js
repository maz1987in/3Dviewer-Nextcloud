/**
 * Tells a click on the model from the end of a drag. Browsers send a click after both, as
 * long as the pointer is released on the canvas it was pressed on, and a drag turns the
 * model: taken for a click, it would place a note wherever it happened to end.
 */

/** How far a pointer may move and still click, in CSS px: a finger or a pen is less steady. */
const MOUSE_SLOP_PX = 5
const TOUCH_SLOP_PX = 14

/**
 * @return {{down: (event: PointerEvent) => void, move: (event: PointerEvent) => void, endedDrag: (event: MouseEvent) => boolean, byTouch: () => boolean}}
 *   `down` and `move` are told of the canvas's pointer events, and `endedDrag` says once of
 *   each click what it was. `byTouch` is whether a finger made the last press: a click does
 *   not say so itself in every browser
 */
export function createCanvasPress() {
	let press = null
	let touch = false

	// The furthest it has been, so a drag that comes back to where it began is still one
	const reach = (event) => {
		if (press) {
			press.moved = Math.max(press.moved, Math.hypot(event.clientX - press.x, event.clientY - press.y))
		}
	}

	return {
		down(event) {
			touch = event.pointerType === 'touch'
			const slop = touch || event.pointerType === 'pen' ? TOUCH_SLOP_PX : MOUSE_SLOP_PX
			press = { x: event.clientX, y: event.clientY, slop, moved: 0 }
		},
		move: reach,
		endedDrag(event) {
			reach(event)
			const dragged = press !== null && press.moved > press.slop
			press = null
			return dragged
		},
		byTouch: () => touch,
	}
}
