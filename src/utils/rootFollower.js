import * as THREE from 'three'

/**
 * Follow the model root: the transform gizmo, Reset, Print check's "Lay on a face" and a
 * scan's "up" move it, and markers drawn under the scene do not move with it by themselves.
 *
 * @param {function(): ?THREE.Object3D} getRoot - the model root now, or null
 * @param {function(): ?THREE.Object3D} [getSpace] - what the markers are drawn in: the root
 *   is followed within it, so moving both together (View in AR moves the whole scene) is no
 *   change
 * @return {{change: function(): ?THREE.Matrix4}} change() is the root's change since it last
 *   looked (now · before⁻¹), or null: no root, a root it had not seen (a new model, taken as it
 *   is), no change, or a placement it cannot undo (a zero scale), which it waits out
 */
/*
 * Within rounding: undoing the space's own transform leaves noise in the last digits. A change
 * below it is not taken, so the matrix kept is the last one moved by: small steps add up.
 */
const nearlyEqual = (a, b) => {
	let size = 1
	for (let i = 0; i < 16; i++) {
		size = Math.max(size, Math.abs(a.elements[i]))
	}
	for (let i = 0; i < 16; i++) {
		if (Math.abs(a.elements[i] - b.elements[i]) > size * 1e-9) {
			return false
		}
	}
	return true
}

export function createRootFollower(getRoot, getSpace = () => null) {
	let root = null
	const before = new THREE.Matrix4()
	const now = new THREE.Matrix4()
	const spaceUndo = new THREE.Matrix4()

	const placement = (object) => {
		object.updateWorldMatrix(true, false)
		now.copy(object.matrixWorld)
		const space = getSpace()
		if (space) {
			space.updateWorldMatrix(true, false)
			now.premultiply(spaceUndo.copy(space.matrixWorld).invert())
		}
		return now
	}

	const change = () => {
		const current = getRoot()
		if (!current) {
			root = null
			return null
		}
		const placed = placement(current)
		if (current !== root) {
			root = current
			before.copy(placed)
			return null
		}
		if (nearlyEqual(before, placed)) {
			return null
		}
		// Scaled through zero: nothing could come back from it, so wait for a placement
		// that can be undone and move by the change from the last one
		if (placed.determinant() === 0) {
			return null
		}
		if (before.determinant() === 0) {
			before.copy(placed)
			return null
		}
		const moved = placed.clone().multiply(before.clone().invert())
		before.copy(placed)
		return moved
	}

	return { change }
}
