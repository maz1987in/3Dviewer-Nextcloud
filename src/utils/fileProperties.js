/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What a model's file says about one of its nodes, as its loader read it, for the Parts
 * panel to show when the part is chosen.
 *
 * Kept beside the scene rather than in `userData`: the GLB export writes `userData` into
 * the file it makes, and the app's bookkeeping would come back as the file's own data
 * when the export is opened. Weakly held, so it goes with the model.
 *
 * Plain data only, and no translations: the thumbnail worker runs the same loaders.
 */

const byNode = new WeakMap()

/**
 * @param {object} node - A node of a loaded model (a THREE.Object3D)
 * @param {object} data - What its file says about it, in the loader's own shape
 */
export function setFileProperties(node, data) {
	byNode.set(node, data)
}

/**
 * @param {object} node - A node of a loaded model
 * @return {?object} What its file says about it, or null
 */
export function fileProperties(node) {
	return byNode.get(node) ?? null
}
