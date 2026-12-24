/**
 * What someone in VR sees of the viewer's scene, on every frame of the headset: the model in
 * front of them at its size (vrPlace.js), the sign beside it (vrSign.js), and where their
 * controllers have taken them (vrControllers.js).
 */

import { Box3, Matrix4 } from 'three'
import { metresPerUnit } from '../ar/limits.js'
import { createControllers } from './vrControllers.js'
import { createPerson, placeModel, reachesPerson } from './vrPlace.js'
import { createSign, SIGN_PLACE, signLines } from './vrSign.js'

/** How near and how far a session draws, in metres. The far end grows with a larger model. */
const SIGHT = Object.freeze({ near: 0.05, far: 100, modelLengths: 5 })

/** Metres a second at a full push of the stick: a walk. */
const SPEED = 1.5

/** A turn, in radians. In steps, since a smooth one makes many people sick. */
const TURN = Math.PI / 6

/** The longest a frame counts for, in seconds: a stall is not one long step. */
const LONGEST_FRAME = 0.1

/**
 * @param {object} options - What there is to see
 * @param {THREE.WebGLRenderer} options.renderer - The viewer's renderer, presenting
 * @param {THREE.Camera} options.camera - The viewer's camera
 * @param {THREE.Scene} options.scene - The viewer's scene; only the sign is added to it
 * @param {() => ?THREE.Object3D} options.model - The open model, or null while one is loading
 * @param {() => number} options.millimetresPerUnit - Millimetres a scene unit is
 * @param {() => Array<?THREE.Object3D>} [options.guides] - The viewer's grid and axes
 * @param {() => void} options.leave - Called when the person asks to leave
 * @return {object} `frame(time, xrFrame, draw)` draws a frame of the
 *   headset with `draw`; `end()` takes away what the session added
 */
export function createVrView({ renderer, camera, scene, model, millimetresPerUnit, guides = () => [], leave }) {
	const head = new Matrix4()
	const readControllers = createControllers()
	let shown = null
	let person = null
	let sign = null
	let said = ''
	let last = null
	let space = null
	let seated = false
	let worn = false

	// The headset was recentred: the model is in front of the person again
	const unseat = () => {
		seated = false
	}

	const takeSignAway = () => {
		if (sign) {
			scene.remove(sign)
			sign.dispose()
			sign = null
		}
	}

	/** Measure the open model, once it is in and again for another one or another unit. */
	const place = () => {
		const root = model()
		const unit = millimetresPerUnit()
		if (shown && (!root || (root === shown.root && unit === shown.unit))) {
			return
		}
		const box = new Box3()
		if (root) {
			root.updateWorldMatrix(true, true)
			box.setFromObject(root)
		}
		shown = { root, unit, ...placeModel(box, metresPerUnit(unit)) }
		person = createPerson(shown)
		seated = false
		said = ''
	}

	/** Have the sign say what the controllers now in hand do; none while a model is loading. */
	const tell = () => {
		const lines = shown.root ? signLines(shown.scale, readControllers.has) : []
		if (said !== lines.join('\n')) {
			said = lines.join('\n')
			takeSignAway()
			if (!said) {
				return
			}
			sign = createSign(lines)
			person.stand(sign, SIGN_PLACE)
			scene.add(sign)
		}
	}

	/**
	 * Bring the person and their eyes up to this frame.
	 *
	 * @param {number} time - When it is, in milliseconds
	 * @param {XRFrame} xrFrame - The headset's frame
	 * @return {boolean} False when they ask to leave
	 */
	const update = (time, xrFrame) => {
		const seconds = last === null ? 0 : Math.min((time - last) / 1000, LONGEST_FRAME)
		last = time
		if (space !== renderer.xr.getReferenceSpace()) {
			space?.removeEventListener('reset', unseat)
			space = renderer.xr.getReferenceSpace()
			space?.addEventListener('reset', unseat)
		}
		const pose = space && xrFrame?.getViewerPose(space)
		if (!pose) {
			// The headset has lost where it is: the eyes are still as carried for the last frame
			return true
		}
		head.fromArray(pose.transform.matrix)

		const asked = readControllers(xrFrame.session.inputSources)
		if (asked.leave) {
			return false
		}
		place()
		// Someone at a computer starts VR with the mouse, then puts the headset on: until then
		// the browser may give the pose of a headset on a desk
		const putOn = !worn && xrFrame.session.visibilityState === 'visible'
		if (!seated || putOn) {
			person.seat(head)
			seated = true
			worn ||= putOn
		}
		if (asked.forward || asked.right) {
			person.walk({ forward: asked.forward * SPEED * seconds, right: asked.right * SPEED * seconds }, head)
		}
		if (asked.turn) {
			person.turn(-asked.turn * TURN, head)
		}
		tell()

		const eyes = renderer.xr.getCamera()
		eyes.cameras.forEach(person.carry)
		// three.js has the two eyes together at the first of them
		eyes.matrix.copy(eyes.cameras[0].matrix)
		return true
	}

	return {
		frame(time, xrFrame, draw) {
			if (!update(time, xrFrame)) {
				leave()
				return
			}
			// three.js gives the headset the camera's clipping range, as metres. The viewer's own
			// is in the file's units, and kept for whatever fits or swaps the camera meanwhile.
			const { near, far } = camera
			camera.near = SIGHT.near
			camera.far = Math.max(SIGHT.far, (shown?.size ?? 0) * SIGHT.modelLengths)
			// Likewise only for the frame, as the switches for them may be used meanwhile
			const hidden = shown ? guides().filter((guide) => guide?.visible && reachesPerson(guide, shown)) : []
			hidden.forEach((guide) => { guide.visible = false })
			try {
				draw(time)
			} finally {
				camera.near = near
				camera.far = far
				hidden.forEach((guide) => { guide.visible = true })
			}
		},

		end() {
			takeSignAway()
			space?.removeEventListener('reset', unseat)
		},
	}
}
