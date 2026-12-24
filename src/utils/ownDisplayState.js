/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The model as it is, whatever the viewer is showing of it.
 *
 * Viewer tools change the live model object: a render mode puts stand-in materials on
 * it; a variant gives it other materials of the file; Wireframe, an open cut and the G-code colour change its materials; the G-code
 * layer slider hides layers; Exploded view moves its parts, the transform gizmo the
 * whole model, and a playing animation its nodes. Each tool records what it changed in
 * a small registry beside it, and `withOwnDisplayState` puts the model's own state back
 * for one synchronous call, then the viewer's. A thumbnail is shared with everyone who
 * can see the file, so it is rendered inside this. Exports written in one synchronous
 * call use `withExportState`, which keeps the variant chosen, where the user placed the
 * model and the pose its animation is in. A new tool that changes the model registers in one of these
 * registries, or in a new one added here, and is covered.
 *
 * Plain module, no Vue and no DOM: the thumbnail renderer that reads it also runs in a
 * Web Worker, where no tool has registered anything and this does nothing.
 */

import { Matrix4 } from 'three'
import { withOwnPlace } from '../compare/openPlace.js'
import { withOwnMaterials } from './materialStandIns.js'
import { withOwnVariant } from './materialVariants.js'
import { withViewerHiddenShown } from './viewerHidden.js'
import { withOwnMaterialProps } from './viewerMaterialProps.js'
import { withOwnTransforms, withPartsTogether } from './viewerTransforms.js'

/**
 * Run `fn` with the model drawn as it is: its own materials (`withOwnMaterials`), those
 * of the file's own look (`withOwnVariant`), with their own property values
 * (`withOwnMaterialProps`, inside both, so it sees them), every
 * part a viewer tool hid shown again, and every object a tool moved where the model puts
 * it, with world matrices to match. Everything goes back to what the viewer was showing
 * before this returns or throws. This is what a thumbnail is drawn in.
 *
 * @param {THREE.Object3D} root - The model
 * @param {Function} fn - Typically a single `renderer.render()`
 * @return {*} What `fn` returns
 */
export function withOwnDisplayState(root, fn) {
	return withOwnMaterials(root, () => withOwnVariant(root, () => withOwnMaterialProps(root, () => withViewerHiddenShown(root, () => withOwnTransforms(root, fn)))))
}

/**
 * Run `fn` with the model as an export writes it. Every format agrees on this: the
 * model's own materials, in the variant showing, and its parts together however Exploded view has moved them,
 * but placed where the user put it with the transform gizmo, not where Compare stands it
 * beside another model, and in the pose its animation is in. STL, OBJ and PLY, and Send to Slicer's copies of them, are written
 * inside this; GLB, USDZ and 3MF are written asynchronously, so the viewer sets the
 * render mode and the explosion aside for them instead (`useRenderMode` and
 * `useExplodedView`'s `suspend`), and GLB and USDZ write a copy with the materials' own
 * values (`exportInput` in useExport.js), which comes to the same. Compare's shift is taken
 * off for those where each reads the model (`withOwnPlace`), so nothing moves on screen.
 *
 * @param {THREE.Object3D} root - The model
 * @param {Function} fn - A single synchronous exporter `parse()`
 * @return {*} What `fn` returns
 */
export function withExportState(root, fn) {
	return withOwnMaterials(root, () => withOwnMaterialProps(root, () => withViewerHiddenShown(root, () => withOwnPlace(root, () => withPartsTogether(root, fn)))))
}

// Three.js is Y-up; STL and every slicer are Z-up: (x, y, z) → (x, −z, y). A turn, not
// a mirror, so each face still points the way it did. Written out, so a zero stays zero
const Y_UP_TO_Z_UP = new Matrix4().set(
	1, 0, 0, 0,
	0, 0, -1, 0,
	0, 1, 0, 0,
	0, 0, 0, 1,
)

/**
 * Run `fn` with the model written in millimetres: every object's world matrix scaled by
 * `millimetresPerUnit` about the scene's origin, and given back before this returns or
 * throws. Inside `withExportState`, for the copy Send to Slicer writes: a slicer reads an
 * STL, OBJ or PLY as millimetres, whatever unit the model was drawn in.
 *
 * With `zUp`, the model is also turned so that what is up in the viewer is up in the file,
 * as a slicer and an STL have it: without it, a model stands in the viewer and lies on its
 * back on the bed.
 *
 * @param {THREE.Object3D} root - The model
 * @param {number} millimetresPerUnit - Millimetres per scene unit (utils/sourceUnits.js)
 * @param {Function} fn - A single synchronous exporter `parse()`
 * @param {object} [options] - Options
 * @param {boolean} [options.zUp] - Turn the model from the viewer's Y up to Z up
 * @return {*} What `fn` returns
 */
export function withMillimetres(root, millimetresPerUnit, fn, { zUp = false } = {}) {
	const scaled = Number.isFinite(millimetresPerUnit) && millimetresPerUnit > 0 && millimetresPerUnit !== 1
	if (!scaled && !zUp) {
		return fn()
	}
	const change = new Matrix4()
	if (scaled) {
		change.makeScale(millimetresPerUnit, millimetresPerUnit, millimetresPerUnit)
	}
	if (zUp) {
		change.multiply(Y_UP_TO_Z_UP)
	}
	const saved = []
	root.traverse((object) => {
		saved.push([object, object.matrixWorld.clone()])
		object.matrixWorld.premultiply(change)
	})
	try {
		return fn()
	} finally {
		for (const [object, matrix] of saved) {
			object.matrixWorld.copy(matrix)
		}
	}
}
