import { LoaderUtils } from 'three'
import { USDAParser } from 'three/examples/jsm/loaders/usd/USDAParser.js'
import { USDCParser } from 'three/examples/jsm/loaders/usd/USDCParser.js'

/**
 * The files a loose USD stage names, which the viewer fetches and packs with it into a USDZ:
 * three's composer resolves a stage's references and textures only inside a package.
 *
 * Three names for each file:
 * - the path as the layer writes it (`../textures/checker.png`);
 * - its key in the package, which is what three's composer looks it up by: the path joined
 *   to the folder of the layer that names it, as `LoaderUtils.resolveURL` joins them, `..`
 *   and all (`parts/../textures/checker.png`);
 * - where it is in the user's files, from the root model's folder, `.` and `..` folded
 *   (`textures/checker.png`), or none when the path leaves that folder or is absolute.
 */

/**
 * @param {string} extension - A file's extension
 * @return {boolean} Whether it is a loose USD stage, which names files beside it
 */
export const isUsdStage = (extension) => ['usd', 'usda', 'usdc'].includes(String(extension).toLowerCase())

/** At most this many files are fetched for one stage, its layers' companions included. */
export const MAX_USD_FILES = 256

const LAYER = /\.(?:usd|usda|usdc)$/i
// What three's package reader keeps of a USDZ's images
const COMPANION = /\.(?:usd|usda|usdc|png|jpe?g|avif)$/i
// Read by three's composer; what they name is never drawn
const UNREAD_FIELDS = new Set(['subLayers', 'subLayerOffsets'])

const CRATE = [0x50, 0x58, 0x52, 0x2d, 0x55, 0x53, 0x44, 0x43] // PXR-USDC

/**
 * @param {Uint8Array} bytes - A layer
 * @return {boolean} Whether it is binary (USDC), by its magic bytes
 */
export function isCrate(bytes) {
	return bytes.length >= CRATE.length && CRATE.every((byte, i) => bytes[i] === byte)
}

/**
 * @param {Uint8Array} bytes - A layer, text or binary
 * @return {?object} Its specs as three's parsers read them; null when it is not a layer
 */
function parsed(bytes) {
	try {
		if (isCrate(bytes)) {
			const copy = bytes.slice()
			return new USDCParser().parseData(copy.buffer)
		}
		return new USDAParser().parseData(new TextDecoder().decode(bytes))
	} catch {
		return null
	}
}

/**
 * @param {string} value - A string in a layer: an asset path, `@` marks and a prim path and
 *   all; a list of them, which three's text parser keeps as one string
 *   (`[@./a.usd@</A>, @./b.usd@]`); or anything else
 * @return {string[]} The paths of the layers and images it names
 */
function companionPaths(value) {
	const marked = [...value.matchAll(/@([^@]*)@/g)].map((match) => match[1])
	return (marked.length > 0 ? marked : [value])
		.map((candidate) => candidate.trim())
		.filter((candidate) => candidate !== '' && !/[\r\n]/.test(candidate) && COMPANION.test(candidate))
}

/**
 * The layers and images a layer names, as it writes them, each once, in the order found.
 * Sub-layers are left out: three's composer does not read them.
 *
 * @param {Uint8Array} bytes - The layer, text (USDA) or binary (USDC)
 * @return {string[]} The paths
 */
export function usdPathsIn(bytes) {
	const data = parsed(bytes)
	const found = new Set()
	const walk = (value) => {
		if (typeof value === 'string') {
			companionPaths(value).forEach((path) => found.add(path))
		} else if (Array.isArray(value)) {
			value.forEach(walk)
		} else if (value && typeof value === 'object') {
			for (const [key, inner] of Object.entries(value)) {
				if (!UNREAD_FIELDS.has(key)) {
					walk(inner)
				}
			}
		}
	}
	for (const spec of Object.values(data?.specsByPath ?? {})) {
		walk(spec?.fields)
	}
	return [...found]
}

/**
 * @param {Blob} blob - A file
 * @return {Promise<Uint8Array>} Its bytes
 */
export async function bytesOf(blob) {
	if (typeof blob.arrayBuffer === 'function') {
		return new Uint8Array(await blob.arrayBuffer())
	}
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(new Uint8Array(reader.result))
		reader.onerror = () => reject(reader.error)
		reader.readAsArrayBuffer(blob)
	})
}

/**
 * @param {string} key - A file's key in the package
 * @return {string} The folder it is in, without a trailing slash; empty at the top
 */
const folderOf = (key) => key.slice(0, Math.max(key.lastIndexOf('/'), 0))

/**
 * The key three's composer looks a file up by in the package: the path joined to the folder
 * of the layer that names it, as `USDComposer._resolveFilePath` joins them.
 *
 * @param {string} layerKey - The naming layer's key; the root's is its own name
 * @param {string} ref - The path as the layer writes it
 * @return {string} The key
 */
export function packageKey(layerKey, ref) {
	const clean = ref.startsWith('./') ? ref.slice(2) : ref
	const base = folderOf(layerKey)
	return base === '' ? clean : LoaderUtils.resolveURL(clean, `${base}/`)
}

/**
 * Where a file a layer names is in the user's files, from the root model's folder.
 *
 * @param {string} layerKey - The naming layer's key
 * @param {string} ref - The path as the layer writes it
 * @return {?string} The path, `.` and `..` folded; null when it leaves the root model's
 *   folder, is absolute, or is a URL
 */
export function folderPath(layerKey, ref) {
	const path = ref.replace(/\\/g, '/')
	if (path.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(path)) {
		return null
	}
	const segments = []
	for (const segment of [...folderOf(layerKey.replace(/\\/g, '/')).split('/'), ...path.split('/')]) {
		if (segment === '' || segment === '.') {
			continue
		}
		if (segment === '..') {
			if (segments.length === 0) {
				return null
			}
			segments.pop()
		} else {
			segments.push(segment)
		}
	}
	return segments.length > 0 ? segments.join('/') : null
}

/**
 * Fetch the files a stage names, and those its layers name in turn, breadth first. Each path
 * in the user's files is fetched once and each key packed once; at most MAX_USD_FILES
 * fetches are made.
 *
 * A file is fetched where the layer says it is; when that is not found, or the path leaves
 * the model's folder or is absolute, by its name beside the model, as for the other formats.
 *
 * @param {string} rootName - The stage's file name, its key in the package
 * @param {Uint8Array} rootBytes - The stage
 * @param {function(string): Promise<?File>} fetchFile - A file by its path from the model's
 *   folder; null when there is none
 * @return {Promise<{files: Array<{path: string, keys: string[], file: File}>, missing: string[]}>}
 *   Each file fetched, by where it was found, with the keys it goes in the package under;
 *   and the paths, as the layers write them, of what was not found
 */
export async function gatherUsdCompanions(rootName, rootBytes, fetchFile) {
	const files = new Map()
	const attempts = new Map()
	const missing = new Set()
	const visited = new Set([rootName])
	let fetches = 0

	const fetchOnce = async (where) => {
		if (!attempts.has(where)) {
			if (fetches >= MAX_USD_FILES) {
				return null
			}
			fetches++
			attempts.set(where, Promise.resolve(fetchFile(where)).catch(() => null))
		}
		return attempts.get(where)
	}

	const queue = [{ key: rootName, bytes: rootBytes }]
	while (queue.length > 0) {
		const { key: layerKey, bytes } = queue.shift()
		for (const ref of usdPathsIn(bytes)) {
			const key = packageKey(layerKey, ref)
			if (visited.has(key)) {
				continue
			}
			visited.add(key)
			const name = ref.replace(/\\/g, '/').split('/').pop()
			const candidates = [...new Set([folderPath(layerKey, ref), name].filter(Boolean))]
			let found = null
			for (const where of candidates) {
				const file = await fetchOnce(where)
				if (file) {
					found = { where, file }
					break
				}
			}
			if (!found) {
				missing.add(ref)
				continue
			}
			const entry = files.get(found.where) ?? { path: found.where, keys: [], file: found.file }
			entry.keys.push(key)
			files.set(found.where, entry)
			if (LAYER.test(ref)) {
				queue.push({ key, bytes: await bytesOf(found.file) })
			}
		}
	}
	return { files: [...files.values()], missing: [...missing] }
}
