/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Where the open model stood before Compare laid it out beside another. Leaving Compare puts it
 * back there: Reset view, the grid and a view link all frame the model where the viewer put it
 * when it loaded, and the button that shows a hidden model again goes with the comparison bar.
 */

/**
 * @param {THREE.Object3D} root - The open model
 * @return {{root: THREE.Object3D, position: THREE.Vector3, visible: boolean, laid: ?THREE.Vector3}} Its
 *   place now; `laid` is set to where Compare then puts it
 */
export function placeOf(root) {
	return { root, position: root.position.clone(), visible: root.visible, laid: null }
}

/**
 * Take Compare's layout away again. Only the shift it made is undone, so a model moved with
 * the transform tool meanwhile keeps its move; one that tool's Reset already returned to its
 * place stays there.
 *
 * @param {object} place - From `placeOf`
 */
export function putBack(place) {
	const { root, position, visible, laid } = place
	root.visible = visible
	if (laid && !root.position.equals(position)) {
		if (root.position.equals(laid)) {
			root.position.copy(position)
		} else {
			root.position.sub(laid).add(position)
		}
		root.updateMatrixWorld(true)
	}
}
