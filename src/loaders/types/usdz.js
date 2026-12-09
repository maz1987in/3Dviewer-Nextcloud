import { USDLoader } from 'three/examples/jsm/loaders/USDLoader.js'
import { USDCParser } from 'three/examples/jsm/loaders/usd/USDCParser.js'
import { USDComposer } from 'three/examples/jsm/loaders/usd/USDComposer.js'
import { BaseLoader, companionLoadingManager } from '../BaseLoader.js'
import { noGeometry } from '../../utils/error-handler.js'
import { foldPath } from '../usdCompanions.js'
import { logger } from '../../utils/logger.js'

/**
 * How long a stage's unit is when the stage does not say: USD's fallback for
 * `metersPerUnit` is centimetres, and AR Quick Look draws such a file in centimetres.
 */
export const FALLBACK_METERS_PER_UNIT = 0.01

/**
 * The root layer's `metersPerUnit` as the file authors it, for each group three's
 * composer returns: three applies it when it is there and treats a stage without one as
 * metres. Kept here, not in userData, which Parts would show.
 */
const authoredMetersPerUnit = new WeakMap()

const INSTALLED = Symbol.for('threedviewer.usdPatches')

/**
 * While a parse runs, the texture decodes of every composer in it. three composes each
 * layer the stage references with a composer of its own, and USDLoader's onLoad waits only
 * for the root's. A parse is synchronous, so one list at a time is enough.
 *
 * @type {?Array<Promise<void>[]>}
 */
let textureDecodes = null

/**
 * The vectors OpenUSD writes into a value itself when every component is a whole number
 * from -128 to 127, one signed byte each, and three r187's USDCParser does not read:
 * GfVec2d, GfVec3d, GfVec3h, GfVec4d and GfVec4h (crate type numbers to component counts).
 * Unread, a `translate (0, 0, 4)` reached the composer as a number, and the file failed to
 * open. The float and int vectors three already reads, the same way.
 */
const INLINED_BYTE_VECTORS = new Map([[19, 2], [23, 3], [25, 3], [27, 4], [29, 4]])

/**
 * The layers a parse is composing now, each with the prim it was referenced for ('' for the
 * whole layer), outermost first. three composes a referenced layer by composing it whole, so
 * a reference back to one of these would be composed again, and again, until the stack ran
 * out. OpenUSD drops such a reference and opens the rest; so does the viewer.
 *
 * @type {Array<{layer: object, prim: string}>}
 */
const composing = []

/**
 * How many layers one parse may compose, references included. A stage with no loop can still
 * reference a layer that references another twice, and so on, which three composes once per
 * path: 2^16 compositions for sixteen such layers. Past this its further references are left
 * out, and it opens with what was composed.
 */
const MAX_USD_COMPOSITIONS = 10000

/** What the parse running now has composed, and whether it has said it left something out */
const parse = { compositions: 0, warned: false }

/**
 * @param {string} message - Why references are left out
 * @param {string} reference - The first one left out
 */
function leaveOut(message, reference) {
	if (!parse.warned) {
		parse.warned = true
		logger.warn('USDLoader', message, { reference })
	}
}

/**
 * Whether a reference leads back into what is being composed. A layer is composed at most
 * twice on one chain: whole, and then for one prim it holds, which is how a layer references
 * a prim of its own by its own path. Anything more is a loop, or the same work again; keying
 * on the prim alone let a layer whose prims reference one another be composed once for every
 * order of its prims.
 *
 * @param {object} layer - The referenced layer
 * @param {string} prim - The prim it is referenced for, or ''
 * @return {boolean} Whether to leave the reference out
 */
function loopsBack(layer, prim) {
	const open = composing.filter((entry) => entry.layer === layer)
	return open.length > 0 && (prim === '' || open.some((entry) => entry.prim !== ''))
}

/**
 * Teach three's USD reader the things above, and to fold `.` and `..` in a package path,
 * once for the page or worker.
 */
function installUsdPatches() {
	if (USDComposer.prototype[INSTALLED]) {
		return
	}
	USDComposer.prototype[INSTALLED] = true

	const compose = USDComposer.prototype.compose
	USDComposer.prototype.compose = function(parsedData, ...rest) {
		// The stage's own layer; a referenced one was put on the list as it was resolved
		const outermost = composing.length === 0
		if (outermost) {
			composing.push({ layer: parsedData, prim: '' })
			parse.compositions = 0
			parse.warned = false
		}
		try {
			const group = compose.call(this, parsedData, ...rest)
			authoredMetersPerUnit.set(group, parsedData?.specsByPath?.['/']?.fields?.metersPerUnit)
			textureDecodes?.push(this.texturePromises)
			return group
		} finally {
			if (outermost) {
				composing.length = 0
			}
		}
	}

	const resolveReference = USDComposer.prototype._resolveReference
	USDComposer.prototype._resolveReference = function(refValue, ...rest) {
		const [, file, prim = ''] = String(refValue ?? '').match(/@([^@]+)@(?:<([^>]+)>)?/) ?? []
		const layer = file === undefined ? undefined : this.assets?.[this._resolveFilePath(file)]
		if (!layer?.specsByPath) {
			return resolveReference.call(this, refValue, ...rest)
		}
		if (loopsBack(layer, prim)) {
			leaveOut('A reference leads back to a layer being composed; it is left out', refValue)
			return null
		}
		if (++parse.compositions > MAX_USD_COMPOSITIONS) {
			leaveOut(`The stage references its layers too many times over; past ${MAX_USD_COMPOSITIONS} they are left out`, refValue)
			return null
		}
		composing.push({ layer, prim })
		try {
			return resolveReference.call(this, refValue, ...rest)
		} finally {
			composing.pop()
		}
	}

	// A path with `.` or `..` in it is looked up folded, as the loose-USD loader packs its
	// companions and as a package's own entries are named
	const resolveFilePath = USDComposer.prototype._resolveFilePath
	USDComposer.prototype._resolveFilePath = function(refPath) {
		return foldPath(resolveFilePath.call(this, refPath))
	}

	const readInlinedValue = USDCParser.prototype._readInlinedValue
	USDCParser.prototype._readInlinedValue = function(valueRep) {
		const components = INLINED_BYTE_VECTORS.get(valueRep.typeEnum)
		if (components === undefined) {
			return readInlinedValue.call(this, valueRep)
		}
		const bytes = new DataView(new ArrayBuffer(4))
		bytes.setUint32(0, valueRep.getInlinedValue(), true)
		return Array.from({ length: components }, (_, i) => bytes.getInt8(i))
	}
}

/**
 * @param {import('three').Object3D} root - A loaded model
 * @return {boolean} Whether it has anything to draw
 */
function drawsSomething(root) {
	let found = false
	root.traverse((child) => {
		found ||= child.isMesh || child.isPoints || child.isLine
	})
	return found
}

/**
 * USDZ, the package phones, Reality Composer and AR tools save: a USD stage, text (USDA)
 * or binary (USDC), with its textures. Read by three's USDLoader.
 *
 * - Nothing the file names outside the package is requested: the loading manager turns
 *   every texture URL that is not the package's own `blob:` into one that requests nothing.
 * - The model is handed over once its textures are decoded, its referenced layers' too,
 *   so the first frame and a thumbnail have them. A texture that fails is left out.
 * - The scene is in metres: three scales the root by the stage's metersPerUnit, and a
 *   stage without one, or with one that is not a length, is centimetres. A Z-up stage is
 *   turned upright by three, on the root.
 */
class UsdzLoader extends BaseLoader {

	/**
	 * @param {string[]} [extensions] - What it opens
	 * @param {string} [format] - The format's name, for the message of a file with nothing
	 *   to draw
	 */
	constructor(extensions = ['usdz'], format = 'USDZ') {
		super('USDLoader', extensions)
		this.format = format
		installUsdPatches()
	}

	/**
	 * @param {ArrayBuffer} arrayBuffer - The .usdz file
	 * @param {object} context - Loading context
	 * @return {Promise<object>} The processed model, with its animations if it has any
	 */
	async loadModel(arrayBuffer, context) {
		const loader = new USDLoader(companionLoadingManager())
		const decodes = []
		const group = await new Promise((resolve, reject) => {
			textureDecodes = decodes
			try {
				loader.parse(arrayBuffer, '', resolve, reject)
			} finally {
				textureDecodes = null
			}
		})
		// The referenced layers' textures too; each decode settles, loaded or not
		await Promise.all(decodes.flat())

		if (!drawsSomething(group)) {
			throw noGeometry(this.format, `No geometry found in the ${this.format} file`)
		}
		// A stage that says no length, or one that is no length at all, is centimetres
		const authored = authoredMetersPerUnit.get(group)
		const metersPerUnit = Number.isFinite(authored) && authored > 0 ? authored : FALLBACK_METERS_PER_UNIT
		group.scale.setScalar(metersPerUnit)
		// The file's unit, and the scale that made its numbers metres, for the unit code to
		// divide back out (utils/sourceUnits.js: usdzUnit, viewerScale) as it does an FBX's
		group.userData.usdMetersPerUnit = metersPerUnit
		group.userData.viewerScale = metersPerUnit

		this.logInfo('USDZ model loaded successfully', {
			animations: group.animations.length,
			metersPerUnit: group.scale.x,
		})

		const result = this.processModel(group, context)
		if (group.animations.length > 0) {
			result.animations = group.animations
		}
		return result
	}

}

export { UsdzLoader }
export default UsdzLoader
