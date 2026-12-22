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
		// LibreDWG's chunk, or its WebAssembly, that can't be fetched is thrown as it is: a
		// network failure, not the file's, which the thumbnailer tries again later
		const { dwgToDxf } = await import('../../drawings/libredwg.js')
		let dxf
		try {
			dxf = await dwgToDxf(arrayBuffer)
		} catch (error) {
			if (!/^LibreDWG /.test(error?.message ?? '')) {
				throw error
			}
			throw unreadable(this.format, error)
		}
		// A buffer of its own, which FS.readFile makes, is handed on without a copy
		const whole = dxf.byteOffset === 0 && dxf.byteLength === dxf.buffer.byteLength
		return super.loadModel(whole ? dxf.buffer : dxf.buffer.slice(dxf.byteOffset, dxf.byteOffset + dxf.byteLength), context)
	}

}

export default DwgLoader
