/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The design each model was drawn from, to draw it again with other settings. Kept beside
 * the model rather than on it, where an export would write it into the file. Small and free
 * of imports: the viewers load it with every model.
 */

/**
 * @typedef {object} ScadDesign
 * @property {string} name - Its file name
 * @property {{path: string, bytes: Uint8Array}[]} files - It, and the files it names
 * @property {ScadParameter[]} parameters - The settings it offers (parameters.js)
 */

const designs = new WeakMap()

/**
 * @param {THREE.Object3D} object - A model
 * @param {ScadDesign} design - What it was drawn from
 */
export const recordDesign = (object, design) => designs.set(object, design)

/**
 * @param {?THREE.Object3D} object - A model
 * @return {?ScadDesign} What it was drawn from; null for any other model
 */
export const designOf = (object) => designs.get(object) ?? null
