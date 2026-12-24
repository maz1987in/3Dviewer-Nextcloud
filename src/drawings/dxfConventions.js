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
const NOTHING = 1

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
	// The base angle is only how angles are written in dialogs: those in the file are measured
	// from the X axis whatever it is, and dxf-viewer adds it, in degrees, to their radians
	delete header.$ANGBASE
	// A size of 0 (the default) or below is a share of the view, whatever the zoom, which
	// dxf-viewer leaves out, point and all. The dot is as large at every zoom too
	const mode = header.$PDMODE ?? DOT
	if (mode !== DOT && mode !== NOTHING && !(header.$PDSIZE > 0)) {
		header.$PDMODE = DOT
	}
}
