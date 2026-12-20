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
 *   to the folder of the layer that names it, as `LoaderUtils.resolveURL` joins them, with
 *   `.` and `..` folded (`textures/checker.png`), as `types/usdz.js` teaches the composer to
 *   fold them. Unfolded, two layers naming each other through `..` made a longer key on every
 *   turn, and each spelling of one file was another copy in the package;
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

/** What a lookup the cap kept from being made comes back as: neither found nor not found. */
const CAPPED = Symbol('capped')

/**
 * How many of a stage's files the viewer fetches at once: what a browser opens to one
 * server over HTTP/1.1. One at a time, a stage of hundreds of layers took as many round
 * trips, each of them a lookup and a download.
 */
export const USD_FETCH_CONCURRENCY = 6

const LAYER = /\.(?:usd|usda|usdc)$/i

/**
 * @param {string} path - A path a stage names
 * @return {boolean} Whether it names a layer (a model), not an image
 */
export const isUsdLayerPath = (path) => LAYER.test(path)
// The images three's package reader keeps, less AVIF, which the server does not serve as a companion
const COMPANION = /\.(?:usd|usda|usdc|png|jpe?g)$/i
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
	return pathsIn(parsed(bytes))
}

/**
 * @param {?object} data - A layer as three's parsers read it
 * @return {string[]} The paths it names, as `usdPathsIn` gives them
 */
function pathsIn(data) {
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
 * @param {string} path - A path in a package
 * @return {string} It with `.` and `..` folded; a `..` above the top is kept. A URL or an
 *   absolute path is returned as it is.
 */
export function foldPath(path) {
	if (path.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(path)) {
		return path
	}
	const segments = []
	for (const segment of path.split('/')) {
		if (segment === '' || segment === '.') {
			continue
		}
		if (segment === '..' && segments.length > 0 && segments[segments.length - 1] !== '..') {
			segments.pop()
		} else {
			segments.push(segment)
		}
	}
	return segments.join('/')
}

/**
 * The key three's composer looks a file up by in the package: the path joined to the folder
 * of the layer that names it, as `USDComposer._resolveFilePath` joins them, then folded as
 * `types/usdz.js` has it fold them.
 *
 * @param {string} layerKey - The naming layer's key; the root's is its own name
 * @param {string} ref - The path as the layer writes it
 * @return {string} The key
 */
export function packageKey(layerKey, ref) {
	const clean = ref.startsWith('./') ? ref.slice(2) : ref
	const base = folderOf(layerKey)
	return foldPath(base === '' ? clean : LoaderUtils.resolveURL(clean, `${base}/`))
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
 * A layer that cannot be read is not packed, and is reported missing: three would fail to
 * open the package.
 *
 * The files a level of layers names are fetched `concurrency` at a time; the result is the
 * same as one at a time, in the same order, unless MAX_USD_FILES is reached partway through
 * a level, when which of that level's files miss out can differ. A level is the files the stage names, then the
 * files those layers name, and so on. A file the cap kept from being looked for at every place
 * it could be is reported skipped, not missing: it may well be there.
 *
 * @param {string} rootName - The stage's file name, its key in the package
 * @param {Uint8Array} rootBytes - The stage
 * @param {function(string): Promise<?File>} fetchFile - A file by its path from the model's
 *   folder; null when there is none
 * @param {object} [options] - Options
 * @param {number} [options.concurrency] - How many fetches may be under way at once
 * @param {function(string): boolean} [options.asks] - Whether a path is ever asked for; one
 *   that is not is not found, at no cost against the cap
 * @return {Promise<{files: Array<{path: string, keys: string[], file: File}>, missing: string[], skipped: string[]}>}
 *   Each file fetched, by where it was found, with the keys it goes in the package under;
 *   the paths, as the layers write them, of what was not found; and of what the cap kept
 *   from being looked for
 */
export async function gatherUsdCompanions(rootName, rootBytes, fetchFile, { concurrency = USD_FETCH_CONCURRENCY, asks = () => true } = {}) {
	const files = new Map()
	const attempts = new Map()
	// Each layer fetched, read once: null when it cannot be
	const layers = new Map()
	const missing = new Set()
	const skipped = new Set()
	const visited = new Set([rootName])
	let fetches = 0

	// A file, null when there is none, or CAPPED when the cap kept it from being asked for
	const fetchOnce = async (where) => {
		if (!asks(where)) {
			return null
		}
		if (!attempts.has(where)) {
			if (fetches >= MAX_USD_FILES) {
				return CAPPED
			}
			fetches++
			attempts.set(where, Promise.resolve(fetchFile(where)).catch(() => null))
		}
		return attempts.get(where)
	}

	// Where a file a layer names was found, and if it is a layer, what it reads as
	const look = async ({ ref, candidates }) => {
		let capped = false
		for (const where of candidates) {
			const file = await fetchOnce(where)
			if (file === CAPPED) {
				capped = true
			} else if (file) {
				if (LAYER.test(ref) && !layers.has(where)) {
					layers.set(where, bytesOf(file).then(parsed))
				}
				return { where, file, data: LAYER.test(ref) ? await layers.get(where) : undefined }
			}
		}
		return capped ? CAPPED : null
	}

	let level = [{ key: rootName, data: parsed(rootBytes) }]
	while (level.length > 0) {
		// What this level names, each key once, in the order the layers name them
		const named = []
		for (const { key: layerKey, data } of level) {
			for (const ref of pathsIn(data)) {
				const key = packageKey(layerKey, ref)
				if (visited.has(key)) {
					continue
				}
				visited.add(key)
				const name = ref.replace(/\\/g, '/').split('/').pop()
				named.push({ ref, key, candidates: [...new Set([folderPath(layerKey, ref), name].filter(Boolean))] })
			}
		}
		const looked = await inTurn(named, concurrency, look)
		level = []
		named.forEach(({ ref, key }, i) => {
			const found = looked[i]
			const isLayer = LAYER.test(ref)
			if (found === CAPPED) {
				skipped.add(ref)
				return
			}
			if (!found || (isLayer && !found.data)) {
				missing.add(ref)
				return
			}
			const known = files.has(found.where)
			const entry = files.get(found.where) ?? { path: found.where, keys: [], file: found.file }
			entry.keys.push(key)
			files.set(found.where, entry)
			// A layer is read once, under the first key it was found by. Read again under
			// every key, a layer naming a copy of itself in a folder that is not there
			// (`sub/a.usda`) was found by its name beside the model at a deeper key on every
			// turn, without end. Under a later key three still finds it, and its textures by
			// their names.
			if (isLayer && !known) {
				level.push({ key, data: found.data })
			}
		})
	}
	return { files: [...files.values()], missing: [...missing], skipped: [...skipped] }
}

/**
 * Work on every item, a few at a time.
 *
 * @template T, R
 * @param {T[]} items - What to work on
 * @param {number} limit - How many may be under way at once
 * @param {function(T): Promise<R>} work - The work on one
 * @return {Promise<R[]>} Each result, in the order of the items
 */
export async function inTurn(items, limit, work) {
	const results = new Array(items.length)
	let next = 0
	const worker = async () => {
		while (next < items.length) {
			const i = next++
			results[i] = await work(items[i])
		}
	}
	await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
	return results
}
