/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The files an OpenSCAD design names: the designs it includes or uses, and theirs, and the
 * models, drawings and pictures it imports. What is missing is OpenSCAD's to say, when it
 * draws the design: a string that looks like a file name may be none.
 */

import { bytesOf, foldPath, inTurn } from '../loaders/usdCompanions.js'
import { MAX_SCAD_FILES } from './limits.js'

// A string, a comment, or what a design includes: whichever starts first, so a `//` in a
// string is no comment and an include in a comment is none
const TOKENS = /"((?:\\[\s\S]|[^"\\])*)"|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\b(include|use)\s*<([^>\n]*)>/g
// What import() and surface() read, and a font's file, which `use` takes
const DATA = /\.(?:stl|off|obj|amf|3mf|dxf|svg|png|dat|csv|json|txt|nef3|ttf|otf)$/i
const DESIGN = /\.scad$/i

/**
 * @param {string} text - A design
 * @return {{path: string, design: boolean}[]} What it names, each once: whether as a design
 */
export function scadPathsIn(text) {
	const found = new Map()
	for (const [, string, keyword, included] of text.matchAll(TOKENS)) {
		const path = keyword ? included.trim() : string
		if (!path || (!keyword && !DATA.test(path)) || /[\\:\r\n]/.test(path) || path.startsWith('/')) {
			continue
		}
		found.set(path, { path, design: Boolean(keyword) && !DATA.test(path) })
	}
	return [...found.values()]
}

/**
 * Fetch the files a design names, and those its includes name in turn. Each is looked for
 * beside the file that names it, where OpenSCAD looks first; one that is not there is left
 * for OpenSCAD to find in the libraries the app brings, or to report.
 *
 * @param {string} text - The design
 * @param {function(string): Promise<?File>} fetchFile - A file by its path from the design's
 *   folder, which may start with `../`; null when there is none
 * @param {object} [options] - Options
 * @param {number} [options.concurrency] - How many fetches may be under way at once
 * @return {Promise<{files: {path: string, file: File}[], skipped: string[]}>} Each file found,
 *   by that path; and those not looked for, past MAX_SCAD_FILES
 */
export async function gatherScadCompanions(text, fetchFile, { concurrency = 6 } = {}) {
	const files = []
	const skipped = []
	const seen = new Set()
	let level = [{ folder: '', text }]
	while (level.length > 0) {
		const named = []
		for (const { folder, text: source } of level) {
			for (const { path, design } of scadPathsIn(source)) {
				const where = foldPath(folder + path)
				if (where === '' || seen.has(where)) {
					continue
				}
				seen.add(where)
				if (seen.size > MAX_SCAD_FILES) {
					skipped.push(path)
				} else {
					named.push({ where, design: design || DESIGN.test(where) })
				}
			}
		}
		const fetched = await inTurn(named, concurrency, async ({ where, design }) => {
			const file = await Promise.resolve(fetchFile(where)).catch(() => null)
			return file && { path: where, file, text: design ? new TextDecoder().decode(await bytesOf(file)) : null }
		})
		level = []
		for (const found of fetched) {
			if (found) {
				files.push({ path: found.path, file: found.file })
				if (found.text !== null) {
					level.push({ folder: found.path.slice(0, found.path.lastIndexOf('/') + 1), text: found.text })
				}
			}
		}
	}
	return { files, skipped }
}
