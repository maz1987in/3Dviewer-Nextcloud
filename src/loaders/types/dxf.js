/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import opentype from 'opentype.js'
import { appAssetPath } from '../appAssetPath.js'
import { BaseLoader } from '../BaseLoader.js'
import { buildDrawing } from '../../drawings/buildDrawing.js'
import { readDxf } from '../../drawings/readDxf.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'

/** The font text is drawn in: narrow, as CAD's own are, with Latin, Greek and Cyrillic. */
const FONT = 'DejaVuSansCondensed.ttf'

/**
 * DXF drawings (src/drawings/).
 */
class DxfLoader extends BaseLoader {

	constructor() {
		super('DxfLoader', ['dxf'])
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
	 * @param {ArrayBuffer} arrayBuffer - The file
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		let content
		try {
			content = await readDxf(arrayBuffer, () => this.loadFont())
		} catch (error) {
			throw unreadable('DXF', error.message)
		}
		if (content.primitives.length === 0) {
			throw noGeometry('DXF', content.solids ? 'Only ACIS solids, which can\'t be read' : 'No entities to draw')
		}
		return this.processModel(buildDrawing(content), context)
	}

}

export default DxfLoader
