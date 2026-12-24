/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What a DXF holds that isn't drawn, by kind, for the statistics panel: a plan with a table
 * or another drawing missing looks as whole as one without. Counted as the file's own program
 * would show it: not what is hidden or on a layer that is off, and what is in a block as
 * often as the block is placed.
 */

import { EXTERNAL, sheetsLeftOut } from './sheets.js'

/** Solids and surfaces kept in ACIS, a modeller's own format that nothing here can read. */
export const ACIS_ENTITIES = ['3DSOLID', 'BODY', 'REGION', 'SURFACE', 'PLANESURFACE', 'EXTRUDEDSURFACE', 'LOFTEDSURFACE', 'REVOLVEDSURFACE', 'SWEPTSURFACE', 'NURBSURFACE']

/**
 * Each kind and the entities of it, in the order they are listed. Other drawings are inserts,
 * and sheets are counted in sheets.js.
 */
const KINDS = [
	['sheets', []],
	['external', []],
	['images', ['IMAGE']],
	['underlays', ['PDFUNDERLAY', 'DWFUNDERLAY', 'DGNUNDERLAY']],
	['embedded', ['OLE2FRAME', 'OLEFRAME']],
	['solids', [...ACIS_ENTITIES, 'MESH']],
	['dimensions', ['DIMENSION']],
	['tables', ['ACAD_TABLE']],
	['construction', ['XLINE', 'RAY']],
	['tolerances', ['TOLERANCE']],
	['other', []],
]

/** The kinds there are, as `Undrawn` names them. */
export const UNDRAWN_KINDS = KINDS.map(([kind]) => kind)

const kindOf = (type) => KINDS.find(([, types]) => types.includes(type))?.[0] ?? 'other'

/**
 * @typedef {object} Undrawn
 * @property {string} kind - `sheets`, `external`, `images`, `underlays`, `embedded`,
 *   `solids`, `dimensions`, `tables`, `construction`, `tolerances` or `other`
 * @property {number} count - How many of them
 * @property {string[]} [names] - The files' names, for other drawings
 */

/**
 * @param {object} dxf - The parsed file, its entities that aren't drawn set apart as `undrawn`
 *   beside the ones that are, in the file and in its blocks (dxfEntities.js)
 * @param {boolean} modelOnly - Whether what is on the printed sheets isn't drawn: it is told as
 *   sheets, and not thing by thing
 * @return {Undrawn[]} What isn't drawn of it, kind by kind
 */
export function undrawnOf(dxf, modelOnly) {
	const layers = dxf.tables?.layer?.layers ?? {}
	const visible = ({ hidden, layer }) => !hidden && !layers[layer]?.frozen && layers[layer]?.visible !== false
	const seen = (entity) => visible(entity) && !(modelOnly && entity.inPaperSpace)
	const files = new Set()
	const known = new Map()

	// What one placing of these leaves out, by kind
	const tally = ({ entities, undrawn }) => {
		const counts = new Map()
		const add = (kind, count) => counts.set(kind, (counts.get(kind) ?? 0) + count)
		for (const { type } of (undrawn ?? []).filter(seen)) {
			add(kindOf(type), 1)
		}
		for (const { name } of (entities ?? []).filter((entity) => entity.type === 'INSERT' && seen(entity))) {
			const block = dxf.blocks?.[name]
			if (!block) {
				continue
			}
			if (block.type & EXTERNAL && !block.entities?.length) {
				files.add((block.xrefPath || name).split(/[\\/]/).pop())
				continue
			}
			if (!known.has(name)) {
				// So that a block placed in itself ends here
				known.set(name, new Map())
				known.set(name, tally(block))
			}
			known.get(name).forEach((count, kind) => add(kind, count))
		}
		return counts
	}

	const counts = tally(dxf)
	if (files.size > 0) {
		counts.set('external', files.size)
	}
	const sheets = sheetsLeftOut(dxf, modelOnly, visible)
	if (sheets > 0) {
		counts.set('sheets', sheets)
	}
	return KINDS.filter(([kind]) => counts.has(kind)).map(([kind]) => ({
		kind,
		count: counts.get(kind),
		...(kind === 'external' ? { names: [...files] } : {}),
	}))
}
