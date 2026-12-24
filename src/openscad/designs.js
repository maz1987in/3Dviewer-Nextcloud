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

/**
 * @typedef {object} ScadReport
 * @property {string[]} missing - The files the design names that were not found
 * @property {string[]} problems - What else OpenSCAD reported as it drew it, in its own words
 */

const designs = new WeakMap()
const reports = new WeakMap()

/**
 * @param {THREE.Object3D} object - A model
 * @param {ScadDesign} design - What it was drawn from
 * @param {ScadReport} [report] - What OpenSCAD said of this drawing
 */
export const recordDesign = (object, design, report) => {
	designs.set(object, design)
	reports.set(object, report)
}

/**
 * @param {?THREE.Object3D} object - A model
 * @return {?ScadDesign} What it was drawn from; null for any other model
 */
export const designOf = (object) => designs.get(object) ?? null

/**
 * @param {?THREE.Object3D} object - A model
 * @return {ScadReport} What OpenSCAD said as it drew it; nothing for any other model
 */
export const reportOf = (object) => reports.get(object) ?? { missing: [], problems: [] }
