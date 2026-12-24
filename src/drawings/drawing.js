/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What the viewer asks of a model that may be a drawing (buildDrawing.js). Small and free of
 * imports: the viewer loads it with every model.
 */

/**
 * @param {?THREE.Object3D} root - A loaded model
 * @return {?{flat: boolean, unit: ?number, layers: number, segments: number, undrawn: (object[]|undefined)}} A
 *   DXF's account of itself, with what of it isn't drawn (undrawn.js) if there is any, or
 *   null for any other model
 */
export function drawingOf(root) {
	let found = null
	root?.traverse?.((child) => {
		found ??= child.userData?.tdvDrawing ?? null
	})
	return found
}

/**
 * @param {?THREE.Object3D} root - A loaded model
 * @return {boolean} Whether it is a drawing in one plane, to be looked at from the front
 */
export const isFlatDrawing = (root) => drawingOf(root)?.flat === true
