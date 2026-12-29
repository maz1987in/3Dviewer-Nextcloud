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

/**
 * @param {?THREE.Object3D} root - A loaded model
 * @return {number} How many sheets with something on them its file has that aren't shown
 */
export const sheetsNotShown = (root) => drawingOf(root)?.undrawn?.find(({ kind }) => kind === 'sheets')?.count ?? 0

/**
 * @param {THREE.Object3D} object - An object of a model
 * @return {boolean} Whether it is text, a dimension, a hatch or survey points that lie in a
 *   model from a DXF: shown with it, and no part of its shape (buildDrawing.js)
 */
export const isDrafting = (object) => object.userData?.tdvDrafting === true

/**
 * @param {?THREE.Object3D} root - A loaded model
 * @return {boolean} Whether any of it is such
 */
export function holdsDrafting(root) {
	let found = false
	root?.traverse?.((child) => {
		found ||= isDrafting(child)
	})
	return found
}

/**
 * @param {THREE.Object3D} object - An object of a drawing
 * @return {boolean} Whether it is a fill or a mask, not text, lines or points (buildDrawing.js)
 */
export const isFill = (object) => object.userData?.tdvFill === true
