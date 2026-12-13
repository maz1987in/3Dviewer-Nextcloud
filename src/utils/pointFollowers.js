import * as THREE from 'three'
import { toRaw } from 'vue'
import { createRootFollower } from './rootFollower.js'
import { closestPart } from './closestPart.js'

/**
 * What each annotation or measurement point follows: the part it is on, once Exploded view
 * has said which parts it moves, or else the model root.
 *
 * @param {function(): ?THREE.Object3D} getRoot - the model root now
 * @param {function(): ?THREE.Object3D} getSpace - what the markers are drawn in
 * @return {object} track, change, setParts and matchAgain, each taking a point
 */
export function createPointFollowers(getRoot, getSpace) {
	// Point (the Vector3 itself) -> { follower, onPart }
	const followers = new WeakMap()
	let parts = null
	let partsRoot = null
	let tolerance = 0

	const inSpace = (matrix) => {
		const space = getSpace()
		if (!space) {
			return matrix.clone()
		}
		space.updateWorldMatrix(true, false)
		return matrix.clone().premultiply(space.matrixWorld.clone().invert())
	}

	// The parts said last, while they are still the shown model's
	const currentParts = () => (parts && partsRoot && getRoot() === partsRoot ? parts : null)

	/**
	 * Start following a point: the part it is on as the parts are now, or else the part it is on
	 * with the parts together, in which case it is moved onto that part where the part is now.
	 *
	 * @param {THREE.Vector3} point - changed in place when it is moved onto its part
	 * @param {boolean} [again] - match it again though it is followed already
	 * @return {boolean} whether it was moved
	 */
	const track = (point, again = false) => {
		const raw = toRaw(point)
		if (!again && followers.has(raw)) {
			return false
		}
		const list = currentParts()
		let mesh = null
		let moved = false
		if (list) {
			let found = closestPart(raw, list.now, tolerance)
			if (!found) {
				found = closestPart(raw, list.together, tolerance)
				if (found) {
					raw.applyMatrix4(found.toNow)
					moved = true
				}
			}
			mesh = found?.mesh ?? null
		}
		const follower = createRootFollower(mesh ? () => mesh : getRoot, getSpace)
		follower.change()
		followers.set(raw, { follower, onPart: mesh !== null })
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
	 * The parts Exploded view is about to move, each placed as it is now and together.
	 *
	 * @param {Array<{mesh: THREE.Mesh, placement: THREE.Matrix4, assembled: THREE.Matrix4}>} list
	 */
	const setParts = (list) => {
		const now = []
		const together = []
		const size = new THREE.Box3()
		const box = new THREE.Box3()
		for (const { mesh, placement, assembled } of list) {
			const raw = toRaw(mesh)
			const placedNow = inSpace(placement)
			const placedTogether = inSpace(assembled)
			const toNow = placedNow.clone().multiply(placedTogether.clone().invert())
			now.push({ mesh: raw, placement: placedNow })
			together.push({ mesh: raw, placement: placedTogether, toNow })
			if (raw.geometry) {
				if (!raw.geometry.boundingBox) {
					raw.geometry.computeBoundingBox()
				}
				size.union(box.copy(raw.geometry.boundingBox).applyMatrix4(placedNow))
			}
		}
		parts = { now, together }
		partsRoot = getRoot()
		tolerance = size.isEmpty() ? 0 : size.getSize(new THREE.Vector3()).length() * 1e-3
	}

	/**
	 * Match a point that follows the root to a part, now that there are parts.
	 *
	 * @param {THREE.Vector3} point - changed in place when it is moved onto its part
	 * @return {boolean} whether it was moved
	 */
	const matchAgain = (point) => {
		const entry = followers.get(toRaw(point))
		if (entry?.onPart) {
			return false
		}
		return track(point, true)
	}

	return { track, change, setParts, matchAgain }
}
