/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The sheets of a DXF: its layouts for printing, in paper space, with the title block and
 * the notes. They aren't drawn beside a model, so how many there are is told. The one that
 * was open when the file was saved has its entities among the file's own, and each of the
 * others in a block.
 */

import { handleOf } from './dxfAnnotations.js'

/** A block's flag for being another file's drawing. */
export const EXTERNAL = 4

/** The block of a sheet, with the number that tells it from the open one's. R12 has a `$`. */
const SHEET = /^[*$]paper_space(\d*)$/i

/**
 * How many sheets have something on them that isn't drawn. Nearly every file has two that
 * nobody used, with the viewports CAD programs give them. A viewport shows the model, which is
 * drawn, so it never counts here (dxfEntities.js takes it out), nor does the outline it is cut to.
 *
 * @param {object} dxf - The parsed file, as for `undrawnOf` (undrawn.js)
 * @param {boolean} modelOnly - Whether the open sheet isn't drawn either
 * @param {function(object): boolean} visible - Whether the file's own program shows an entity
 * @return {number} How many
 */
export function sheetsLeftOut(dxf, modelOnly, visible) {
	const known = new Map()
	const contentOf = ({ entities, undrawn }) => [...entities ?? [], ...undrawn ?? []]
	const shows = (entity) => {
		// An ATTDEF is the pattern of a block's attribute
		if (!visible(entity) || entity.type === 'ATTDEF' || dxf.viewportOutlines?.has(handleOf(entity.handle))) {
			return false
		}
		const { type, name } = entity
		if (type !== 'INSERT') {
			return true
		}
		if (!known.has(name)) {
			// So that a block placed in itself ends here
			known.set(name, false)
			const block = dxf.blocks?.[name]
			// Another file's drawing is on the sheet, whatever is in it
			known.set(name, Boolean(block) && (Boolean(block.type & EXTERNAL) || contentOf(block).some(shows)))
		}
		return known.get(name)
	}

	const found = new Set()
	for (const [name, block] of Object.entries(dxf.blocks ?? {})) {
		const sheet = SHEET.exec(name)
		if (sheet && contentOf(block).some(shows)) {
			found.add(sheet[1])
		}
	}
	if (modelOnly && contentOf(dxf).some((entity) => entity.inPaperSpace && shows(entity))) {
		found.add('')
	}
	return found.size
}
