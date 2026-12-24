/**
 * Where the open model is to someone in VR, and how big. A headset works in metres and the
 * scene in the file's units, so an STL's millimetres would each be a metre. The scene is
 * left as it is, for the tools that work in it on every frame; the person is put into it
 * instead: their eyes are carried to the scene's place and units before each frame is drawn.
 */

import { Matrix4, Vector3 } from 'three'

/** The longest side of a model shown at its real size, in metres. */
const REAL = Object.freeze({ min: 0.05, max: 30 })

/** The longest side a smaller or a larger model is shown at, at the most, in metres. */
const SHOWN = Object.freeze({ small: 0.5, large: 2 })

/** Where a model that would fit on a table stands: how high, and how far its middle is, in metres. */
const TABLE = Object.freeze({ upTo: 0.5, height: 0.9, distance: 0.7 })

/** How far the nearest side of a larger one is: in metres, or in its longest sides if that is more. */
const FLOOR = Object.freeze({ distance: 1.5, lengths: 0.75 })

const UP = new Vector3(0, 1, 0)

// What a scale may be out by after the arithmetic, and still be the round one
const NEARLY = 1e-9

/**
 * The scales models are drawn and made at: 1, 2, 5, 10, 20, 50 …
 *
 * @param {number} ratio - What would make it exactly the size wanted, 1 or more
 * @param {boolean} [up] - The next round one up, rather than down
 * @return {number} The round scale
 */
function roundScale(ratio, up = false) {
	const power = 10 ** Math.floor(Math.log10(ratio * (1 + NEARLY)))
	return power * (up
		? [1, 2, 5, 10].find((step) => step * power >= ratio * (1 - NEARLY))
		: [5, 2, 1].find((step) => step * power <= ratio * (1 + NEARLY)))
}

/**
 * How big the model is shown, and where it stands to someone at the origin of the room
 * facing -Z.
 *
 * @param {THREE.Box3} box - The model's bounds in the scene; may be empty
 * @param {number} metresPerUnit - Metres a scene unit is
 * @return {{unitsPerMetre: number, scale: ?string, size: number, onTable: boolean, spot: THREE.Vector3, anchor: THREE.Vector3}}
 *   Scene units a metre of the room is; the scale it is shown at, such as '1:20', or null at
 *   its real size; its longest side as shown, in metres; whether it stands at table height; and the spot in the room, in
 *   metres, where the middle of its bottom, `anchor` in the scene, is
 */
export function placeModel(box, metresPerUnit) {
	const sides = box.getSize(new Vector3()).multiplyScalar(metresPerUnit)
	const real = Math.max(sides.x, sides.y, sides.z)

	let shown = 1
	let scale = null
	if (real > 0 && real < REAL.min * (1 - NEARLY)) {
		shown = roundScale(SHOWN.small / real)
		scale = `${shown}:1`
	} else if (real > REAL.max * (1 + NEARLY)) {
		const down = roundScale(real / SHOWN.large, true)
		shown = 1 / down
		scale = `1:${down}`
	}

	const size = real * shown
	const onTable = size <= TABLE.upTo * (1 + NEARLY)
	const away = onTable
		? TABLE.distance
		: Math.max(FLOOR.distance, size * FLOOR.lengths) + sides.z * shown / 2
	const middle = box.isEmpty() ? new Vector3() : box.getCenter(new Vector3())
	return {
		unitsPerMetre: 1 / (metresPerUnit * shown),
		scale,
		size,
		onTable,
		spot: new Vector3(0, onTable ? TABLE.height : 0, -away),
		anchor: new Vector3(middle.x, box.isEmpty() ? 0 : box.min.y, middle.z),
	}
}

/**
 * Whether the viewer's grid or its axes would run through someone looking at the model. Their
 * size is a number of units whatever the unit is: under a mug in metres, a 10 m grid at the
 * height of the person's waist. Round a larger model, which stands on the floor, they are the floor.
 *
 * @param {THREE.GridHelper|THREE.AxesHelper} guide - The grid or the axes
 * @param {object} place - From placeModel
 * @return {boolean} True for one not to draw
 */
export function reachesPerson(guide, place) {
	const { geometry } = guide
	if (!geometry.boundingBox) {
		geometry.computeBoundingBox()
	}
	// Both are drawn from their middle, and lie along x
	return place.onTable && geometry.boundingBox.max.x / place.unitsPerMetre >= TABLE.distance
}

/**
 * Which way a head faces over the floor, about the upright. Looking straight down or up,
 * that is where the top or the bottom of the head points.
 *
 * @param {THREE.Matrix4} head - The head's pose
 * @return {number} Radians; 0 faces -Z
 */
function facing(head) {
	const e = head.elements
	if (Math.hypot(e[8], e[10]) > 0.1) {
		return Math.atan2(e[8], e[10])
	}
	return e[9] > 0 ? Math.atan2(-e[4], -e[6]) : Math.atan2(e[4], e[6])
}

/**
 * Someone in the room with the model. Heads are poses in the headset's own space, in
 * metres, as `XRFrame.getViewerPose` gives them.
 *
 * @param {object} place - From placeModel
 * @return {object} The person: `seat`, `walk`, `turn`, `carry` and `stand`
 */
export function createPerson(place) {
	const { unitsPerMetre, spot, anchor } = place
	// The headset's own space to the room, in metres
	const toRoom = new Matrix4()
	const change = new Matrix4()
	const at = new Vector3()
	const inRoom = new Matrix4()

	return {
		/**
		 * Stand them at the start: the model in front of them, whichever way they face.
		 *
		 * @param {THREE.Matrix4} head - Where their head is
		 */
		seat(head) {
			at.setFromMatrixPosition(head)
			toRoom.makeRotationY(-facing(head)).multiply(change.makeTranslation(-at.x, 0, -at.z))
		},

		/**
		 * Move them over the floor, forward being the way their head faces.
		 *
		 * @param {{forward: number, right: number}} step - How far, in metres
		 * @param {THREE.Matrix4} head - Where their head is
		 */
		walk({ forward, right }, head) {
			at.set(right, 0, -forward).applyAxisAngle(UP, facing(inRoom.multiplyMatrices(toRoom, head)))
			toRoom.premultiply(change.makeTranslation(at))
		},

		/**
		 * Turn them where they stand.
		 *
		 * @param {number} angle - Radians about the upright; to the right is less than 0
		 * @param {THREE.Matrix4} head - Where their head is
		 */
		turn(angle, head) {
			at.setFromMatrixPosition(inRoom.multiplyMatrices(toRoom, head))
			toRoom.premultiply(change.makeTranslation(-at.x, 0, -at.z))
				.premultiply(change.makeRotationY(angle))
				.premultiply(change.makeTranslation(at.x, 0, at.z))
		},

		/**
		 * Put an eye where the person is in the scene, in the scene's units. Its projection
		 * is made to draw at a distance in units what it drew at that distance in metres.
		 *
		 * @param {THREE.Camera} eye - The eye as three.js set it for this frame, in metres
		 */
		carry(eye) {
			eye.matrix.premultiply(toRoom)
			at.setFromMatrixPosition(eye.matrix)
			eye.matrix.setPosition(toScene(at))
			eye.projectionMatrix.elements[14] *= unitsPerMetre
			eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()
		},

		/**
		 * Stand something of the session's own in the room.
		 *
		 * @param {THREE.Object3D} object - What to stand, made in metres
		 * @param {{x: number, y: number, z: number, yaw: number}} where - Where in the room, and its turn about the upright
		 */
		stand(object, { x, y, z, yaw }) {
			object.position.copy(toScene(at.set(x, y, z)))
			object.quaternion.setFromAxisAngle(UP, yaw)
			object.scale.setScalar(unitsPerMetre)
			object.updateMatrixWorld(true)
		},
	}

	/**
	 * @param {THREE.Vector3} point - In the room, in metres; changed
	 * @return {THREE.Vector3} The same point, in the scene
	 */
	function toScene(point) {
		return point.sub(spot).multiplyScalar(unitsPerMetre).add(anchor)
	}
}
