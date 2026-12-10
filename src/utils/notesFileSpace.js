/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * The points of the annotations JSON file, on the model rather than where the viewer drew
 * them. Each opening centres a model by moving its root, by an amount that depends on its
 * size, and the transform gizmo moves it too: a scene point written on one opening lands
 * elsewhere on the model on another, or on another version of the file. A file written
 * from 3.8 on says `space: 'model'`; one without it was written in scene space and is read
 * that way.
 */

import { modelToScene, sceneToModel, toPlain } from './noteSpace.js'

const isPoint = (p) => p !== null && typeof p === 'object' && [p.x, p.y, p.z].every(Number.isFinite)

/** Where each list keeps its points */
const POINT_KEYS = {
	annotations: ['point'],
	measurements: ['point1', 'point2'],
	angles: ['point1', 'vertex', 'point2'],
}

/**
 * @param {object} doc - the file
 * @param {Function} convert - (point) => point
 * @return {object} a copy with every well-formed point converted; anything else as it was,
 *   for the importer to skip
 */
function mapPoints(doc, convert) {
	const out = { ...doc }
	for (const [list, keys] of Object.entries(POINT_KEYS)) {
		if (!Array.isArray(doc[list])) continue
		out[list] = doc[list].map((entry) => {
			if (entry === null || typeof entry !== 'object') return entry
			const copy = { ...entry }
			for (const key of keys) {
				if (isPoint(entry[key])) copy[key] = convert(entry[key])
			}
			return copy
		})
	}
	return out
}

/**
 * The file to write: its points on the model.
 *
 * @param {object} doc - the file, with the points where the viewer draws them
 * @param {?THREE.Object3D} modelRoot - the open model's root; with none, the file is left
 *   in scene space, unmarked
 * @return {object} the file to write
 */
export function notesFileInModelSpace(doc, modelRoot) {
	if (!modelRoot) return doc
	return { ...mapPoints(doc, (p) => sceneToModel(p, modelRoot)), space: 'model' }
}

/**
 * The file as the viewer draws it: a file on the model placed on the model open now; an
 * older file, in scene space, as it was.
 *
 * @param {object} doc - the parsed file
 * @param {?THREE.Object3D} modelRoot - the open model's root
 * @return {object} the file with its points where the viewer draws them, unmarked
 */
export function notesFileInSceneSpace(doc, modelRoot) {
	if (doc?.space !== 'model') return doc
	const { space: _space, ...rest } = doc
	return modelRoot ? mapPoints(rest, (p) => toPlain(modelToScene(p, modelRoot))) : rest
}
