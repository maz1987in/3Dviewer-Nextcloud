/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The fonts a drawing's text is drawn in: DejaVu, and for the characters DejaVu lacks
 * (Chinese, Japanese, Korean), a fallback, loaded only for those characters. dxf-viewer is
 * given them loaded, DejaVu first, and takes each character from the first that has it.
 */

import { MTextFormatParser } from 'dxf-viewer/src/MTextFormatParser.js'
import { ParseSpecialChars } from 'dxf-viewer/src/TextRenderer.js'
import { logger } from '../utils/logger.js'

/** The entities whose text dxf-viewer draws. */
const TEXT_ENTITIES = new Set(['TEXT', 'MTEXT', 'ATTRIB', 'ATTDEF', 'DIMENSION'])

/** What dxf-viewer writes a measured value with: digits, and either decimal separator. */
const MEASURED = '0123456789.,'

/**
 * The suffixes a dimension's value may be given (DIMPOST, as in `<> mm`): the file's, each
 * dimension style's, and a dimension's own overrides. All of them, whichever applies.
 *
 * @param {object} dxf - The parsed file
 * @param {object[]} dimensions - Its DIMENSION entities
 * @return {string[]} The suffixes
 */
function dimensionSuffixes(dxf, dimensions) {
	const styles = Object.values(dxf.tables?.dimstyle?.dimStyles ?? {}).map((style) => style.DIMPOST)
	const overrides = dimensions.flatMap((entity) => (entity.xdata?.ACAD?.DSTYLE?.values ?? []).map(({ value }) => value))
	return [dxf.header?.$DIMPOST, ...styles, ...overrides].filter((value) => typeof value === 'string')
}

/**
 * @param {object} entity - A text entity
 * @return {string[]} Its text as dxf-viewer reads it, before `\U+4E2D` is read as 中
 */
function textsOf(entity) {
	if (entity.type !== 'MTEXT') {
		return [entity.text]
	}
	const parser = new MTextFormatParser()
	parser.Parse(entity.text)
	return Array.from(parser.GetText())
}

/**
 * The characters of a drawing's text, in its model and paper spaces and its blocks. A few
 * too many costs a slice of the fallback at most, so nothing is left out for being unused.
 *
 * @param {object} dxf - The parsed file
 * @return {Set<string>} Its characters, one code point each, without control characters
 */
export function textChars(dxf) {
	const chars = new Set()
	const add = (text) => {
		for (const char of ParseSpecialChars(text)) {
			if (char.codePointAt(0) >= 0x20) {
				chars.add(char)
			}
		}
	}
	const entities = [dxf.entities ?? [], ...Object.values(dxf.blocks ?? {}).map((block) => block.entities ?? [])].flat()
	for (const entity of entities) {
		if (!TEXT_ENTITIES.has(entity.type) || typeof entity.text !== 'string') {
			continue
		}
		try {
			textsOf(entity).forEach(add)
		} catch {
			// dxf-viewer leaves it out too
		}
	}
	// A dimension drawn from its points has no text in the file: dxf-viewer writes its value
	const dimensions = entities.filter((entity) => entity.type === 'DIMENSION')
	if (dimensions.length > 0) {
		add(MEASURED)
		dimensionSuffixes(dxf, dimensions).forEach(add)
	}
	return chars
}

/**
 * @param {object} font - An opentype.js font
 * @param {string} char - One code point
 * @return {boolean} Whether it has a glyph for it
 */
function hasChar(font, char) {
	return Boolean(font.tables.cmap.glyphIndexMap[char.codePointAt(0)])
}

/**
 * @param {object} dxf - The parsed file
 * @param {?function(): Promise<?object>} loadFont - Loads DejaVu, an opentype.js font
 * @param {?function(string[]): Promise<object[]>} [loadFallback] - Loads fonts for the
 *   characters DejaVu lacks
 * @return {Promise<?object[]>} The fonts, DejaVu first; null when the drawing has no text, or
 *   DejaVu can't be loaded, so that it is drawn without its text
 */
export async function drawingFonts(dxf, loadFont, loadFallback = null) {
	const chars = textChars(dxf)
	if (chars.size === 0 || !loadFont) {
		return null
	}
	let base
	try {
		base = await loadFont()
	} catch (error) {
		logger.warn('drawingFonts', 'The font could not be loaded; text is left out', error)
		return null
	}
	if (!base) {
		return null
	}
	const missing = [...chars].filter((char) => !hasChar(base, char))
	if (missing.length === 0 || !loadFallback) {
		return [base]
	}
	try {
		return [base, ...await loadFallback(missing)]
	} catch (error) {
		logger.warn('drawingFonts', 'The font for Chinese, Japanese and Korean could not be loaded; those characters show as question marks', error)
		return [base]
	}
}
