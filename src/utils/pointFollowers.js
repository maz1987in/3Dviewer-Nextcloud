import * as THREE from 'three'
import { toRaw } from 'vue'
import { createRootFollower } from './rootFollower.js'
import { closestPart } from './closestPart.js'

/**
 * What each annotation or measurement point follows: the part it is on, once Exploded view
 * has said it moves the parts, or else the model root.
 *
 * @param {function(): ?THREE.Object3D} getRoot - the model root now
 * @param {function(): ?THREE.Object3D} getSpace - what the markers are drawn in
 * @return {object} track, change, setParts, snapshot and matchAgain
 */
export function createPointFollowers(getRoot, getSpace) {
	// Point (the Vector3 itself) -> { follower, mesh, toNow, onPart, tried }
	const followers = new WeakMap()
	let getParts = null
	let partsRoot = null
	// Which model's parts a point was matched against: each is matched once per model, so a
	// point on no part is not looked for on every move, nor taken by a part passing it
	let partsModel = 0

	const inSpace = (matrix) => {
		const space = getSpace()
		if (!space) {
			return matrix.clone()
		}
		space.updateWorldMatrix(true, false)
		return matrix.clone().premultiply(space.matrixWorld.clone().invert())
	}

	/**
	 * The parts as they are now, and together, while they are the shown model's: read when a
	 * point is matched, never kept, as the parts move.
	 *
	 * @return {?object}
	 */
	const snapshot = () => {
		if (!getParts || !partsRoot || getRoot() !== partsRoot) {
			return null
		}
		const now = []
		const together = []
		const size = new THREE.Box3()
		const box = new THREE.Box3()
		for (const { mesh, placement, assembled } of getParts()) {
			const raw = toRaw(mesh)
			const placedNow = inSpace(placement)
			const placedTogether = inSpace(assembled)
			now.push({ mesh: raw, placement: placedNow })
			together.push({ mesh: raw, placement: placedTogether, toNow: placedNow.clone().multiply(placedTogether.clone().invert()) })
			if (raw.geometry) {
				if (!raw.geometry.boundingBox) {
					raw.geometry.computeBoundingBox()
				}
				size.union(box.copy(raw.geometry.boundingBox).applyMatrix4(placedNow))
			}
		}
		const tolerance = size.isEmpty() ? 0 : size.getSize(new THREE.Vector3()).length() * 1e-3
		return { now, together, tolerance }
	}

	/**
	 * Start following a point: the part it is on as the parts are now. A stored or imported
	 * point is where it is on the model with the parts together: on no part as they are now,
	 * it is matched against them together and moved onto its part where the part now is.
	 *
	 * @param {THREE.Vector3} point - changed in place when it is moved onto its part
	 * @param {object} [options] - options
	 * @param {boolean} [options.together] - the point is placed on the model with the parts together
	 * @param {boolean} [options.again] - match it again though it is followed already
	 * @param {?object} [options.parts] - a snapshot() to match against, taken once for many points
	 * @param {?THREE.Vector3} [options.like] - a point followed already, whose part this one is
	 *   on as well, though it may be a little off its surface
	 * @return {boolean} whether it was moved
	 */
	const track = (point, { together = false, again = false, parts = undefined, like = null } = {}) => {
		const raw = toRaw(point)
		if (!again && followers.has(raw)) {
			return false
		}
		const list = parts === undefined ? snapshot() : parts
		let mesh = null
		let toNow = null
		const lead = like && toRaw(like) !== raw ? followers.get(toRaw(like)) : null
		if (lead) {
			mesh = lead.mesh
			toNow = lead.toNow
		} else if (list) {
			let found = closestPart(raw, list.now, list.tolerance)
			if (!found && together) {
				found = closestPart(raw, list.together, list.tolerance)
				toNow = found?.toNow ?? null
			}
			mesh = found?.mesh ?? null
		}
		const moved = together && toNow !== null
		if (moved) {
			// Through the reactive entry, if it is one, so whatever shows it sees the move
			point.applyMatrix4(toNow)
		}
		const follower = createRootFollower(mesh ? () => mesh : getRoot, getSpace)
		follower.change()
		followers.set(raw, { follower, mesh, toNow, onPart: mesh !== null, tried: list ? partsModel : null })
		return moved
	}

	/**
	 * @param {THREE.Vector3} point - a point tracked or not
	 * @return {?THREE.Matrix4} what moved it since it was last asked about, or null
	 */
	const change = (point) => {
		const entry = followers.get(toRaw(point))
		if (!entry) {
			track(point)
			return null
		}
		return entry.follower.change()
	}

	/**
	 * Exploded view is about to move the parts of the shown model.
	 *
	 * @param {function(): Array<{mesh: THREE.Mesh, placement: THREE.Matrix4, assembled: THREE.Matrix4}>} parts
	 *   each part as it is now and together, read whenever a point is matched
	 */
	const setParts = (parts) => {
		const root = getRoot()
		if (root !== partsRoot) {
			partsModel++
		}
		getParts = parts
		partsRoot = root
	}

	/**
	 * Match a point that follows the root to a part, once per model.
	 *
	 * @param {THREE.Vector3} point - a point drawn before the parts were said
	 * @param {?object} parts - a snapshot()
	 * @param {?THREE.Vector3} [like] - as for track()
	 * @return {boolean} whether it was moved (never: it is where the parts are now)
	 */
	const matchAgain = (point, parts, like = null) => {
		const entry = followers.get(toRaw(point))
		if (entry && (entry.onPart || entry.tried === partsModel)) {
			return false
		}
		return track(point, { again: true, parts, like })
	}

	return { track, change, setParts, snapshot, matchAgain }
}
