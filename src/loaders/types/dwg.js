/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { DxfLoader } from './dxf.js'
import { unreadable } from '../../utils/error-handler.js'

/**
 * DWG drawings: turned into DXF by LibreDWG (src/drawings/libredwg.js), loaded only now,
 * and drawn as a DXF is.
 */
class DwgLoader extends DxfLoader {

	constructor() {
		super('DwgLoader', ['dwg'], 'DWG')
	}

	/**
	 * @param {ArrayBuffer} arrayBuffer - The file
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		let dxf
		try {
			const { dwgToDxf } = await import('../../drawings/libredwg.js')
			dxf = await dwgToDxf(arrayBuffer)
		} catch (error) {
			throw unreadable(this.format, error)
		}
		return super.loadModel(dxf.buffer.slice(dxf.byteOffset, dxf.byteOffset + dxf.byteLength), context)
	}

}

export default DwgLoader
