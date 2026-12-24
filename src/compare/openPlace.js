/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Where the open model stood before Compare laid it out beside another. Leaving Compare puts it
 * back there: Reset view, the grid and a view link all frame the model where the viewer put it
 * when it loaded, and the button that shows a hidden model again goes with the comparison bar.
 * An export written meanwhile is of the model there too, not of the layout (withOwnPlace).
 *
 * Plain module, no Vue and no DOM: ownDisplayState.js, which a Web Worker reads, imports it.
 */

import { ownTransformOf } from '../utils/viewerTransforms.js'

// The open model -> its place, from when Compare first lays it out or hides it until it is left
const places = new WeakMap()

/**
 * @param {THREE.Object3D} root - The open model
 * @return {{root: THREE.Object3D, position: THREE.Vector3, visible: boolean, laid: ?THREE.Vector3}} Its
 *   place now; `laid` is set to where Compare then puts it
 */
export function placeOf(root) {
	const place = { root, position: root.position.clone(), visible: root.visible, laid: null }
	places.set(root, place)
	return place
}

/**
 * The transform tool's Reset has put a model where it was loaded, off Compare's layout: that is
 * now its own place, and what moves it next moves it from there.
 *
 * @param {THREE.Object3D} root - The model
 */
export function placeReset(root) {
	const place = places.get(root)
	if (place) {
		place.position = root.position.clone()
		place.laid = null
	}
}

/**
 * Where a model stands without the shift Compare made: a move made with the transform tool
 * meanwhile is kept.
 *
 * @param {object} place - From `placeOf`
 * @return {?THREE.Vector3} Its position, or null when it stands there already
 */
function ownPosition(place) {
	const { root, position, laid } = place
	if (!laid || root.position.equals(position)) {
		return null
	}
	if (root.position.equals(laid)) {
		return position.clone()
	}
	// Where it was loaded, as `withOwnTransforms` puts it for a copy standing as its file does
	if (ownTransformOf(root)?.position.equals(root.position)) {
		return null
	}
	return root.position.clone().sub(laid).add(position)
}

/**
 * Take Compare's layout away again, for good.
 *
 * @param {object} place - From `placeOf`
 */
export function putBack(place) {
	const { root, visible } = place
	const own = ownPosition(place)
	places.delete(root)
	root.visible = visible
	if (own) {
		root.position.copy(own)
		root.updateMatrixWorld(true)
	}
}

/**
 * Whether Compare has a model elsewhere than its own place, or hidden.
 *
 * @param {THREE.Object3D} root - The model
 * @return {boolean}
 */
export function isLaidOut(root) {
	const place = places.get(root)
	return Boolean(place) && (ownPosition(place) !== null || root.visible !== place.visible)
}

/**
 * Run `fn` with a model in its own place and showing, whatever Compare does with it, then put
 * it back as Compare has it. World matrices are brought up to date both ways. Synchronous, so
 * nothing else can draw the model in between.
 *
 * @param {THREE.Object3D} root - The model
 * @param {() => unknown} fn - A single synchronous read of the model
 * @return {unknown} What `fn` returns
 */
export function withOwnPlace(root, fn) {
	if (!isLaidOut(root)) {
		return fn()
	}
	const place = places.get(root)
	const laid = { position: root.position.clone(), visible: root.visible }
	const stand = (position, visible) => {
		root.visible = visible
		root.position.copy(position)
		root.updateMatrixWorld(true)
	}
	stand(ownPosition(place) ?? root.position, place.visible)
	try {
		return fn()
	} finally {
		stand(laid.position, laid.visible)
	}
}
