/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** How scripts/pack-scad-library.mjs makes an OpenSCAD library smaller. */

import { strFromU8, strToU8, unzipSync, zipSync } from 'three/examples/jsm/libs/fflate.module.js'

// What a comment can't begin in, kept as it is; a comment; or spaces at the end of a line
const TOKENS = /("(?:\\[\s\S]|[^"\\])*"|\b(?:include|use)\s*<[^>\n]*>)|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|[ \t\r]+(?=\n|$)/g

// Whose work a part is, and on what terms, stays with the code
const CREDIT = /https?:\/\/|licen[sc]e|copyright|creative commons|public domain|\boriginally\b|(?:inspired|written|created|contributed) by/i

/**
 * @param {string} code - A design
 * @return {string} It without comments, or spaces at the end of a line. Its line breaks stay,
 *   and so does a comment that names a source, an author or a licence, line by line
 */
export function stripComments(code) {
	return code
		.replace(TOKENS, (match, kept, comment) => {
			if (!comment || CREDIT.test(comment)) {
				return comment ?? kept ?? ''
			}
			return comment.startsWith('/*') ? comment.replace(/[^\n]+/g, '') || ' ' : ''
		})
		// What was between a line's code and its comment
		.replace(TOKENS, (match, kept, comment) => comment?.trimEnd() ?? kept ?? '')
}

/**
 * @param {Uint8Array} zip - A library, as a ZIP
 * @return {Uint8Array} The ZIP the app ships; the same for the same files
 */
export function packLibrary(zip) {
	const files = Object.entries(unzipSync(zip))
		.map(([name, data]) => [name, name.endsWith('.scad') ? strToU8(stripComments(strFromU8(data))) : data])
	return zipSync(Object.fromEntries(files), { level: 9, mtime: new Date(1980, 0, 1) })
}
