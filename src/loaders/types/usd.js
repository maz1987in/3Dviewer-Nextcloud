import { zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { UsdzLoader } from './usdz.js'
import { bytesOf } from '../usdCompanions.js'

/**
 * A loose USD stage (.usd, .usda, .usdc): a root layer, with the layers it references and the
 * textures they name in folders beside it, as Blender, Houdini and Pixar's samples save one.
 *
 * three's composer resolves references and textures only inside a package, so the stage is
 * packed with the files the viewer fetched for it (`usdCompanions.js`) into a USDZ, in memory,
 * and opened as one: the root first, as a package's rules want it, and each file under the
 * keys three looks it up by (`_usdKeys`). A file the viewer did not find is not in the
 * package, and is not asked for anywhere.
 */
class UsdLoader extends UsdzLoader {

	constructor() {
		super(['usd', 'usda', 'usdc'], 'USD')
	}

	/**
	 * @param {ArrayBuffer} arrayBuffer - The root layer
	 * @param {object} context - Loading context
	 * @param {string} [context.filename] - Its name, a path or not
	 * @param {string} [context.fileExtension] - Its extension
	 * @param {Array<File & {_usdKeys?: string[], _relativePath?: string}>} [context.additionalFiles]
	 *   - The files it names, each with its keys in the package
	 * @return {Promise<object>} The processed model
	 */
	async loadModel(arrayBuffer, context = {}) {
		const extension = String(context.fileExtension || 'usd').toLowerCase()
		const named = String(context.filename ?? '').split('/').pop()
		// The root's key: what the companions' keys were worked out from. Its extension tells
		// three how to read it.
		const root = named.toLowerCase().endsWith(`.${extension}`) ? named : `stage.${extension}`
		const entries = { [root]: new Uint8Array(arrayBuffer) }
		for (const file of context.additionalFiles ?? []) {
			const bytes = await bytesOf(file)
			for (const key of file._usdKeys ?? [file._relativePath ?? file.name]) {
				entries[key] ??= bytes
			}
		}
		const packed = zipSync(entries, { level: 0 })
		return super.loadModel(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength), context)
	}

}

export default UsdLoader
