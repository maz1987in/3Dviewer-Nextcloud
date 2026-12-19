import { Rhino3dmLoader } from '../three/3DMLoader.js'
import { appAssetPath } from '../appAssetPath.js'
import { BaseLoader } from '../BaseLoader.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'
import { keepInstanceAttributes } from '../rhinoBlocks.js'

/**
 * Rhinoceros 3DM loader.
 *
 * Uses three.js's `Rhino3dmLoader` (kept in `../three/` until three's release for rhino3dm 9),
 * which spawns a Web Worker that downloads `rhino3dm.js` + `rhino3dm.wasm` (~3.9 MB) on
 * first use. Both come from the `rhino3dm` npm package and are copied into the app's
 * top-level `rhino3dm/` directory by `scripts/copy-decoders.mjs`, so no CDN traffic happens
 * at runtime — that matters for air-gapped Nextcloud deployments. The copy also rewrites
 * the glue so it runs without `unsafe-eval` (#204).
 *
 * The loader handles: meshes, NURBS curves (tessellated to lines), points,
 * SubD objects (approximated), per-layer colors, and basic materials.
 * Rhino blocks (instances) are expanded automatically, and each instance is given the
 * attributes the loader leaves off it (its layer, name, and whether that layer is shown).
 */
/**
 * How long a decode may take before it is treated as a worker that will never answer.
 * Generous: it covers downloading the runtime as well as decoding the file.
 */
const PARSE_TIMEOUT_MS = 120000

/**
 * How long the images stored in a file keep their blob: URLs. The loader makes one for each
 * and never takes it back, which would keep every image opened in memory. Their loading
 * starts while the model is built and reads memory only, so this is far longer than it takes.
 */
const IMAGE_URL_MS = 60000

/**
 * The error a Rhino3dmLoader rejection carries. Its worker reports failures as
 * `{ type: 'error', error: { message } }` rather than as an Error.
 *
 * @param {unknown} reason - What parse() rejected with
 * @return {Error}
 */
function toError(reason) {
	// An Error is the decoder's own download failing, not the file: kept as it is, so the
	// thumbnailer still knows a network failure by its words
	if (reason instanceof Error) {
		return reason
	}
	const message = reason?.error?.message || reason?.message
	return unreadable('3DM', message ? `3DM decoding failed: ${message}` : String(reason))
}

/**
 * Rhino3dmLoader, with each block instance it builds given its own attributes, and the URLs
 * it makes for a file's images taken back.
 */
class BlockLayerRhino3dmLoader extends Rhino3dmLoader {

	/**
	 * @param {() => void} onUnmatched - Called when the instances could not be matched
	 */
	constructor(onUnmatched) {
		super()
		this.onUnmatched = onUnmatched
	}

	_createGeometry(data) {
		const object = super._createGeometry(data)
		if (!keepInstanceAttributes(object, data)) {
			this.onUnmatched()
		}
		const urls = [...(data.files?.values() ?? [])].map((file) => file.url).filter(Boolean)
		if (urls.length > 0) {
			setTimeout(() => urls.forEach((url) => URL.revokeObjectURL(url)), IMAGE_URL_MS)
		}
		return object
	}

}

class ThreeDMLoader extends BaseLoader {

	constructor() {
		super('Rhino3dmLoader', ['3dm'])
		this.loader = null
	}

	async loadModel(arrayBuffer, context) {
		this.loader = new BlockLayerRhino3dmLoader(() => {
			this.logWarning('3DM block instances could not be matched to the file; they keep no layer')
		})
		// Point at the bundled rhino3dm assets served by the Nextcloud app.
		// Trailing slash required — rhino3dm's internal loader appends the
		// filename directly.
		this.loader.setLibraryPath(appAssetPath('rhino3dm'))

		// parse() is callback-based; wrap in a promise so we can await it.
		// Rhino3dmLoader only hears from its worker by message, and a worker whose
		// runtime fails to start never sends one, so parse() would wait forever and
		// the viewer would spin with no error (#204). The deadline turns that into one.
		let timer
		let object3D
		try {
			object3D = await new Promise((resolve, reject) => {
				timer = setTimeout(() => {
					reject(new Error('3DM decoding did not finish: the rhino3dm runtime did not respond'))
				}, PARSE_TIMEOUT_MS)
				try {
					this.loader.parse(arrayBuffer, resolve, (reason) => reject(toError(reason)))
				} catch (e) {
					reject(e)
				}
			})
		} finally {
			clearTimeout(timer)
			// Each load creates its own loader; terminate its worker either way.
			this.loader.dispose()
		}

		if (!object3D || object3D.children.length === 0) {
			throw noGeometry('3DM', 'No valid geometry found in 3DM file')
		}

		this.logInfo('3DM model loaded successfully', {
			children: object3D.children.length,
		})

		return this.processModel(object3D, context)
	}

}

export default ThreeDMLoader
