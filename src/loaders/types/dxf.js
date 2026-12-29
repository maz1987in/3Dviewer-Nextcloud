/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import opentype from 'opentype.js'
import { appAssetPath } from '../appAssetPath.js'
import { BaseLoader } from '../BaseLoader.js'
import { buildDrawing } from '../../drawings/buildDrawing.js'
import { BACKGROUND } from '../../drawings/legibleColor.js'
import { readDxf } from '../../drawings/readDxf.js'
import { noGeometry, onlySheets, unreadable } from '../../utils/error-handler.js'
import { logger } from '../../utils/logger.js'

/** The font text is drawn in: narrow, as CAD's own are, with Latin, Greek and Cyrillic. */
const FONT = 'DejaVuSansCondensed.ttf'

/**
 * DXF drawings (src/drawings/).
 */
export class DxfLoader extends BaseLoader {

	/**
	 * @param {string} [name] - The loader's name
	 * @param {string[]} [extensions] - What it opens
	 * @param {string} [format] - The format's name in what it says of a file
	 */
	constructor(name = 'DxfLoader', extensions = ['dxf'], format = 'DXF') {
		super(name, extensions)
		this.format = format
	}

	/**
	 * @return {Promise<object>} The font, from the app's own files
	 */
	async loadFont() {
		const response = await fetch(appAssetPath('fonts', FONT))
		if (!response.ok) {
			throw new Error(`${FONT}: ${response.status}`)
		}
		return opentype.parse(await response.arrayBuffer())
	}

	/**
	 * The fonts for characters DejaVu lacks: the slices of Noto Sans SC and KR in fonts-cjk/
	 * that hold them, fetched together. A slice that fails is left out, and its characters
	 * show as question marks.
	 *
	 * @param {string[]} chars - Characters, one code point each
	 * @return {Promise<object[]>} opentype.js fonts, in the order they are looked in
	 */
	async loadFallback(chars) {
		const { slicesFor } = await import('../../drawings/cjkSlices.js')
		const slices = slicesFor(chars)
		const loaded = await Promise.allSettled(slices.map(async (slice) => {
			const response = await fetch(appAssetPath('fonts-cjk', `${slice}.woff`))
			if (!response.ok) {
				throw new Error(`${slice}.woff: ${response.status}`)
			}
			return opentype.parse(await response.arrayBuffer())
		}))
		for (const { status, reason } of loaded) {
			if (status === 'rejected') {
				logger.warn('DxfLoader', 'A slice of the font for Chinese, Japanese and Korean could not be loaded', reason)
			}
		}
		return loaded.filter(({ status }) => status === 'fulfilled').map(({ value }) => value)
	}

	/**
	 * @param {ArrayBuffer} arrayBuffer - The file
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		let content
		try {
			content = await readDxf(arrayBuffer, () => this.loadFont(), (chars) => this.loadFallback(chars))
		} catch (error) {
			throw unreadable(this.format, error.message)
		}
		// Masks alone show nothing
		if (content.primitives.every(({ color }) => color === BACKGROUND)) {
			const others = content.undrawn.find(({ kind }) => kind === 'external')
			const sheets = content.undrawn.find(({ kind }) => kind === 'sheets')
			if (sheets && !content.solids && !others) {
				throw onlySheets(sheets.count)
			}
			throw noGeometry(this.format, content.solids
				? 'Only ACIS solids, which can\'t be read'
				: others ? `Only references to other drawings: ${others.names.join(', ')}` : 'No entities to draw')
		}
		return this.processModel(buildDrawing(content), context)
	}

}

export default DxfLoader
