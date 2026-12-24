/**
 * What the controllers of a VR session ask for: the sticks to move and turn, and B or Y to
 * leave. Read from the session's input sources on every frame, by the `xr-standard` mapping
 * every headset's browser gives its controllers.
 */

// Where `xr-standard` has them
const TOUCHPAD = 2
const B_OR_Y = 5

/** How far from its middle a stick may rest, of 1. */
const REST = 0.15

/** How far a stick is pushed to turn, and how far back it comes before it turns again. */
const TURN = Object.freeze({ at: 0.7, again: 0.4 })

/**
 * @param {number} value - Where a stick is along an axis, from -1 to 1
 * @return {number} The same, from 0 where it leaves its rest
 */
const pushed = (value) => Math.sign(value) * Math.max(0, Math.abs(value) - REST) / (1 - REST)

/**
 * A controller's stick, or its touchpad while that is pressed: a thumb only resting on a
 * touchpad moves nobody.
 *
 * @param {Gamepad} gamepad - The controller's
 * @return {{x: number, y: number}} From -1 to 1; forward is less than 0
 */
function stickOf({ axes, buttons }) {
	if (axes.length >= 4) {
		return { x: axes[2], y: axes[3] }
	}
	return buttons[TOUCHPAD]?.pressed ? { x: axes[0], y: axes[1] } : { x: 0, y: 0 }
}

/**
 * @return {(inputSources: ?Iterable<XRInputSource>) => {forward: number, right: number, turn: number, leave: boolean}}
 *   Reads `XRSession.inputSources` on a frame, giving
 *   `{ forward, right, turn, leave }`: how fast to move, up to 1; -1 or 1 on the frame a turn to
 *   the left or the right is asked for; and true on the frame B or Y is pressed. Its `has`
 *   is what the controllers read last can do: how many `sticks`, up to 2, and `leave`.
 */
export function createControllers() {
	let turned = 0
	// One held since before VR started is not a press
	let held = true

	const read = (inputSources) => {
		const controllers = [...(inputSources ?? [])]
			.filter((source) => source.gamepad?.mapping === 'xr-standard' && !source.hand)
		const withStick = controllers.filter(({ gamepad }) => gamepad.axes.length >= 2)
		const left = withStick.find((source) => source.handedness === 'left') ?? withStick[0]
		const right = withStick.find((source) => source !== left)
		read.has = {
			sticks: Math.min(withStick.length, 2),
			leave: controllers.some(({ gamepad }) => gamepad.buttons.length > B_OR_Y),
		}

		const move = left ? stickOf(left.gamepad) : { x: 0, y: 0 }
		// With one controller, its stick turns instead of moving sideways
		const sideways = right ? stickOf(right.gamepad).x : move.x
		let forward = -pushed(move.y) || 0
		let across = right ? pushed(move.x) : 0
		const fast = Math.max(1, Math.hypot(forward, across))
		forward /= fast
		across /= fast

		let turn = 0
		if (Math.abs(sideways) >= TURN.at && Math.sign(sideways) !== turned) {
			turned = turn = Math.sign(sideways)
		} else if (Math.abs(sideways) < TURN.again) {
			turned = 0
		}

		const pressed = controllers.some(({ gamepad }) => gamepad.buttons[B_OR_Y]?.pressed)
		const leave = pressed && !held
		held = pressed

		return { forward, right: across, turn, leave }
	}
	read.has = { sticks: 0, leave: false }
	return read
}
