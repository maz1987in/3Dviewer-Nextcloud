/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What DXF files take for granted and dxf-viewer doesn't know, put right in the parsed file
 * before anything is drawn from it.
 */

/** `$PDMODE` of points drawn as a dot, and of points not drawn at all. */
const DOT = 0
export const NOTHING = 1

/**
 * Settle the header's variables that dxf-viewer reads another way than CAD programs do.
 *
 * @param {object} dxf - The parsed file
 */
export function settleHeader(dxf) {
	const header = dxf.header
	if (!header) {
		return
	}
	const written = { ...header }
	// The base angle is only how angles are written in dialogs: those in the file are measured
	// from the X axis whatever it is, and dxf-viewer adds it, in degrees, to their radians
	delete header.$ANGBASE
	// A size of 0 (the default) or below is a share of the view, whatever the zoom, which
	// dxf-viewer leaves out, point and all. The dot is as large at every zoom too
	const mode = header.$PDMODE ?? DOT
	if (mode !== DOT && mode !== NOTHING && !(header.$PDSIZE > 0)) {
		header.$PDMODE = DOT
	}
	if (written.$ANGBASE || written.$PDMODE !== header.$PDMODE) {
		// For where the drawing was before this was put right (asBefore.js)
		dxf.headerBefore = written
	}
}

/**
 * Declare the layers entities are on that the LAYER table lacks, as minimal files and those
 * of scripts leave them, in the white CAD programs give them. Names are the same in capitals
 * or not: an entity takes the spelling of the table, or of the first to use the name.
 *
 * @param {object} dxf - The parsed file
 */
export function declareLayers(dxf) {
	dxf.tables ??= {}
	dxf.tables.layer ??= {}
	const layers = dxf.tables.layer.layers ??= {}
	const declared = new Map(Object.values(layers).filter(({ name }) => typeof name === 'string').map(({ name }) => [name.toUpperCase(), name]))
	const known = new Set(declared.values())
	for (const { entities, undrawn } of [dxf, ...Object.values(dxf.blocks ?? {})]) {
		for (const entity of [...entities ?? [], ...undrawn ?? []]) {
			const { layer } = entity
			if (typeof layer !== 'string' || known.has(layer)) {
				continue
			}
			const key = layer.toUpperCase()
			if (!declared.has(key)) {
				declared.set(key, layer)
				known.add(layer)
				layers[layer] = { name: layer, visible: true, frozen: false, colorIndex: 7, color: 0xffffff }
			}
			entity.layer = declared.get(key)
		}
	}
}
