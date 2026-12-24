/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Whether a file opens with its edges drawn: a CAD part does, as in a CAD program, and
 * anything else does not, as on a scanned or modelled shape they are noise. What someone
 * chooses with the Edges switch is kept in this browser for each of the two apart.
 */

const STORAGE_KEY = 'threedviewer.edges'

/** The formats read by OCCT, which knows a part's faces (loaders/brepFaces.js) */
const CAD_EXTENSIONS = ['step', 'stp', 'iges', 'igs', 'brep', 'brp', 'fcstd']

/**
 * @typedef {{cad: boolean, other: boolean}} EdgesChoice
 */

/**
 * @param {?string} filename - A file's name or path
 * @return {'cad'|'other'} Which of the two choices it opens by
 */
export function edgesKind(filename) {
	const [, extension = ''] = /\.([^./]+)$/.exec(filename ?? '') ?? []
	return CAD_EXTENSIONS.includes(extension.toLowerCase()) ? 'cad' : 'other'
}

/** @return {EdgesChoice} What was chosen, or what files open with until something is */
export function readEdgesChoice() {
	let saved = null
	try {
		saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
	} catch { /* storage may be disabled */ }
	return {
		cad: typeof saved?.cad === 'boolean' ? saved.cad : true,
		other: typeof saved?.other === 'boolean' ? saved.other : false,
	}
}

/**
 * @param {EdgesChoice} choice - What to keep
 */
export function saveEdgesChoice({ cad, other }) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify({ cad, other }))
	} catch { /* storage may be disabled */ }
}
