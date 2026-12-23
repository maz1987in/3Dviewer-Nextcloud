import { RhinoLoader } from '../rhinoLoader.js'
import { appAssetPath } from '../appAssetPath.js'
import { BaseLoader } from '../BaseLoader.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ERROR_TYPES, modelError, noGeometry, unreadable } from '../../utils/error-handler.js'

/**
 * Rhinoceros 3DM loader.
 *
 * Uses three.js's `Rhino3dmLoader`, which spawns a Web Worker that downloads
 * `rhino3dm.js` + `rhino3dm.wasm` (~2.8 MB) on first use. Both come from the
 * `rhino3dm` npm package and are copied into the app's top-level `rhino3dm/`
 * directory by `scripts/copy-decoders.mjs`, so no CDN traffic happens at
 * runtime — that matters for air-gapped Nextcloud deployments. The copy also
 * rewrites the glue so it runs without `unsafe-eval` (#204).
 *
 * The loader handles: meshes, NURBS curves (tessellated to lines), points,
 * SubD objects (approximated), per-layer colors, and basic materials.
 * What it shows otherwise than three.js's loader does is in RhinoLoader: Rhino blocks
 * (instances) with their own layer and name, and the blocks inside them.
 */
/**
 * How long a decode may take before it is treated as a worker that will never answer.
 * Generous: it covers downloading the runtime as well as decoding the file.
 */
const PARSE_TIMEOUT_MS = 120000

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
 * How many objects were left out for want of a display mesh. Rhino keeps surfaces and solids
 * as exact shapes, which rhino3dm cannot turn into triangles, and saves the triangles it
 * draws them with beside them only when it has any, and not at all with "Save small".
 *
 * @param {?import('three').Object3D} object3D - What the loader made of the file
 * @return {{all: number, shown: number}} The objects, each once; and those of them its author
 *   left showing, by themselves and by their layer
 */
function withoutDisplayMeshIn(object3D) {
	const { warnings = [], layers = [] } = object3D?.userData ?? {}
	const missing = warnings.filter(({ type }) => type === 'missing mesh')
	const shown = missing.filter(({ visible, layerIndex }) => visible !== false && layers[layerIndex]?.visible !== false)
	const count = (list) => new Set(list.map(({ guid }) => guid)).size
	return { all: count(missing), shown: count(shown) }
}

class ThreeDMLoader extends BaseLoader {

	constructor() {
		super('Rhino3dmLoader', ['3dm'])
		this.loader = null
	}

	async loadModel(arrayBuffer, context) {
		this.loader = new RhinoLoader(() => {
			this.logWarning('3DM blocks inside blocks were left out: they lead back to themselves, or are too many')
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

		const withoutDisplayMesh = withoutDisplayMeshIn(object3D)
		if (!object3D || object3D.children.length === 0) {
			if (withoutDisplayMesh.all > 0) {
				throw modelError(ERROR_TYPES.EMPTY, t('threedviewer', 'This 3DM file was saved without display meshes, so there is nothing to show. Open it in Rhino in a shaded view and save it without “Save small”.'), '3DM: no object has a display mesh')
			}
			throw noGeometry('3DM', 'No valid geometry found in 3DM file')
		}

		this.logInfo('3DM model loaded successfully', {
			children: object3D.children.length,
		})

		const result = await this.processModel(object3D, context)
		return withoutDisplayMesh.shown > 0 ? { ...result, leftOut: { withoutDisplayMesh: withoutDisplayMesh.shown } } : result
	}

}

export default ThreeDMLoader
