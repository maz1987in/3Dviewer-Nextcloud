import * as THREE from 'three'

/**
 * Follow the model root: the transform gizmo, Reset, Print check's "Lay on a face" and a
 * scan's "up" move it, and markers drawn under the scene do not move with it by themselves.
 *
 * @param {function(): ?THREE.Object3D} getRoot - the model root now, or null
 * @return {{change: function(): ?THREE.Matrix4}} change() is the root's change since it last
 *   looked (now · before⁻¹), or null: no root, a root it had not seen (a new model, taken as it
 *   is), no change, or a placement it cannot undo (a zero scale)
 */
export function createRootFollower(getRoot) {
	let root = null
	const before = new THREE.Matrix4()

	const change = () => {
		const now = getRoot()
		if (!now) {
			root = null
			return null
		}
		now.updateWorldMatrix(true, false)
		if (now !== root) {
			root = now
			before.copy(now.matrixWorld)
			return null
		}
		if (before.equals(now.matrixWorld)) {
			return null
		}
		const undo = before.determinant() === 0 ? null : before.clone().invert()
		before.copy(now.matrixWorld)
		return undo ? now.matrixWorld.clone().multiply(undo) : null
	}

	return { change }
}
