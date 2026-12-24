/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Multi-file model loading helpers
 * Inspired by WARP-LAB/files_3dmodelviewer approach
 */

import { generateUrl } from '@nextcloud/router'
import { buildFileUrl, buildPublicDepUrl, isPublicShare } from '../composables/usePublicShare.js'
import { parse3dsDependencies, parseFbxTextures } from './binaryModelDependencies.js'
import { downloadError } from '../utils/error-handler.js'
import { asciiTrim, hasScheme, isFileUrl, fallsBackToName, materialDirectory, nameOnlyRef, normaliseRef, percentDecoded } from './textureReferences.js'
import { logger } from '../utils/logger.js'
import { getFulfilledValues, pushAll } from '../utils/arrayHelpers.js'
import { readBody, throwIfAborted } from '../utils/readBody.js'
import { gatherUsdCompanions, isUsdLayerPath, isUsdStage } from './usdCompanions.js'
import { VIEWER_CONFIG } from '../config/viewer-config.js'
import {
	getCached,
	setCached,
	generateCacheKey,
	isCacheAvailable,
} from '../utils/dependencyCache.js'

/**
 * What the downloads of one load share. Once its signal is aborted the downloads and lookups
 * under way stop, no more is asked for, and the load ends with an AbortError: a file it cut
 * short is never taken for one not found (loadWithDependencies). Only a folder being listed is
 * listed to the end, as another load may be waiting for the same listing.
 *
 * @typedef {object} CompanionLoad
 * @property {AbortSignal} [signal] - Stops it
 * @property {function(number): void} [onReceived] - Told of the bytes of its companions as they
 *   arrive: how many more, over them all
 */

/**
 * Fetch a file from URL and return as File object
 * @param {string} url - URL to fetch from
 * @param {string} name - Filename for the File object
 * @param {string} defaultType - Default MIME type if not detected
 * @param {object} options - Additional options
 * @param {boolean} options.useCache - Whether to use cache (default: true)
 * @param {number} options.fileId - File ID for caching
 * @param {string} options.version - The file's version (versionOf); not cached without one
 * @param {AbortSignal} options.signal - Stops the download
 * @param {function(number): void} options.onReceived - Told how many more bytes have arrived
 * @param {number|string} options.modelId - The model that names the file: its pictures are sent for
 *   it alone where a share allows no download and Nextcloud (31) does not show them on their own
 * @return {Promise<File>}
 */
export async function fetchFileFromUrl(url, name, defaultType = 'application/octet-stream', options = {}) {
	const { useCache = true, fileId = null, modelId = null, version, signal, onReceived } = options
	throwIfAborted(signal)
	const cacheable = useCache && fileId && version && isCacheAvailable()

	// Try cache first if enabled and fileId is available
	if (cacheable) {
		try {
			const cacheKey = generateCacheKey(fileId, name)
			const cached = await getCached(cacheKey, version)

			if (cached && !cached.expired) {
				logger.info('MultiFileHelpers', 'Using cached dependency', { name, cacheHit: true })
				const file = new File([cached.data], name, { type: cached.mimeType })
				// Its version is a date and a size, which is not proof: a thumbnail, kept for
				// good, must not be made from it
				file._fromCache = true
				return file
			}
		} catch (error) {
			logger.warn('MultiFileHelpers', 'Cache read failed, fetching from network', error)
		}
	}

	// Fetch from network
	logger.info('MultiFileHelpers', 'Fetching from network', { name, cacheHit: false })
	let response = await fetch(url, { signal })
	if (response.status === 403 && modelId && !isPublicShare()) {
		response = await fetch(`${url}?model=${encodeURIComponent(modelId)}`, { signal })
	}

	if (!response.ok) {
		throw new Error(`${url} ${response.status} ${response.statusText}`)
	}

	const arrayBuffer = await readBody(response, { signal, onBytes: newBytes(onReceived) })
	const mimeType = response.headers.get('content-type') || defaultType
	const sizeMB = arrayBuffer.byteLength / (1024 * 1024)

	// Store in cache (skip if file is too large to prevent memory issues)
	const maxFileSizeMB = VIEWER_CONFIG.cache?.maxFileSizeMB || 10
	if (cacheable && sizeMB <= maxFileSizeMB) {
		try {
			const cacheKey = generateCacheKey(fileId, name)
			await setCached(cacheKey, {
				fileId,
				filename: name,
				data: arrayBuffer,
				mimeType,
				size: arrayBuffer.byteLength,
				version,
			})
			logger.info('MultiFileHelpers', 'Dependency cached', { name, sizeMB: sizeMB.toFixed(2) })
		} catch (error) {
			logger.warn('MultiFileHelpers', 'Cache write failed, continuing', error)
		}
	} else if (sizeMB > maxFileSizeMB) {
		logger.info('MultiFileHelpers', 'File too large to cache, skipping', { name, sizeMB: sizeMB.toFixed(2) })
	}

	const blob = new Blob([arrayBuffer], { type: mimeType })
	return new File([blob], name, { type: mimeType })
}

/**
 * @param {function(number): void} [onReceived] - Told how many more bytes have arrived
 * @return {function(number): void} The same, told how many have in all
 */
function newBytes(onReceived) {
	let before = 0
	return (received) => {
		onReceived?.(received - before)
		before = received
	}
}

/**
 * The folder listings of the model loads running now, each folder's once, shared by every
 * lookup in them; null when none is. A model's textures are looked for in parallel, each
 * listing the model's folder and then its subfolders, so without this every texture listed
 * them all again. Dropped when the last load ends, so the next one sees the files as they are;
 * and a listing is used for LISTING_LIFETIME_MS at most, so a load that never ends (a download
 * that stalled) does not keep later ones from seeing files added since. A listing that failed
 * is not kept: the next lookup lists the folder again, as every lookup did before.
 *
 * @type {?Map<string, {listing: Promise<{ok: boolean, files: object[], folders: object[]}>, at: number}>}
 */
let listings = null
let loadsListing = 0

/** How long a folder listing is shared for, in milliseconds */
const LISTING_LIFETIME_MS = 30000

/**
 * @param {string} folder - A folder, relative to the user's files; '' for their root
 * @param {boolean} [retry] - Whether to list it again, once, when another lookup's listing
 *   of it failed: each lookup listed it itself before, so one failure lost one file only
 * @return {Promise<{ok: boolean, files: object[], folders: object[]}>} Its files and folders,
 *   dependencies included; ok false, and both empty, when it could not be listed
 */
function listFolder(folder, retry = true) {
	const key = String(folder ?? '').replace(/^\/+|\/+$/g, '')
	const shared = listings?.get(key)
	if (shared && Date.now() - shared.at < LISTING_LIFETIME_MS) {
		return retry ? shared.listing.then((listing) => (listing.ok ? listing : listFolder(key, false))) : shared.listing
	}
	const listing = fetchListing(key)
	if (listings) {
		const entry = { listing, at: Date.now() }
		listings.set(key, entry)
		listing.then(({ ok }) => {
			if (!ok && listings?.get(key) === entry) {
				listings.delete(key)
			}
		})
	}
	return listing
}

/**
 * @param {string} folder - A folder, relative to the user's files; '' for their root
 * @return {Promise<{ok: boolean, files: object[], folders: object[]}>} See listFolder
 */
async function fetchListing(folder) {
	const params = new URLSearchParams()
	if (folder) {
		params.set('folder', folder)
	}
	// includeDependencies is what makes a lookup able to find anything: without it the
	// server filters the listing to 3D models and drops every image
	params.set('includeDependencies', '1')
	try {
		const response = await fetch(generateUrl('/apps/threedviewer/api/files/list') + `?${params.toString()}`)
		if (!response.ok) {
			logger.warn('MultiFileHelpers', 'Failed to list a folder', { folder, status: response.status })
			return { ok: false, files: [], folders: [] }
		}
		const data = await response.json()
		// Backend returns { files: [], folders: [] }; an object of them is taken too
		const asArray = (value) => (Array.isArray(value) ? value : (value ? Object.values(value) : []))
		return { ok: true, files: asArray(data?.files), folders: asArray(data?.folders) }
	} catch (error) {
		logger.warn('MultiFileHelpers', 'Error listing a folder', { folder, error })
		return { ok: false, files: [], folders: [] }
	}
}

/**
 * Run a model load with the folder listings shared across its lookups (see `listings`).
 *
 * @template T
 * @param {function(): Promise<T>} load - The load
 * @return {Promise<T>} What it returns
 */
async function withSharedListings(load) {
	loadsListing++
	listings ??= new Map()
	try {
		return await load()
	} finally {
		loadsListing--
		if (loadsListing === 0) {
			listings = null
		}
	}
}

/**
 * What tells one content of a file from the next, for the dependency cache: its date, and
 * its size too, as a date is a whole second and a sync client may keep an older one.
 *
 * @param {object} file - The file, as the server describes it
 * @return {string|undefined} Undefined when the server did not say
 */
function versionOf(file) {
	const { mtime, size } = file
	return Number.isFinite(mtime) && Number.isFinite(size) ? `${mtime}-${size}` : undefined
}

/**
 * Gets file ID by path using the file listing API.
 *
 * Returns `{ id, subdir, version }` where `subdir` is the subdirectory the file was
 * found in (relative to the requested directory), or `null` if found at the
 * root, and `version` is versionOf it. Returns `null` instead of an object if the file is
 * not found at all.
 *
 * @param {string} filePath - Path to the file
 * @param {AbortSignal} [signal] - Ends the lookup, which then finds nothing
 * @return {Promise<{id: number, subdir: string|null, version: string|undefined}|null>}
 */
export async function getFileIdByPath(filePath, signal) {
	let filename = ''
	let normalizedDirPath = ''

	// The file-listing API requires a session. On a public share every call here
	// would 401, so short-circuit: callers fall back to the token-keyed public
	// routes where one exists (the OBJ's .mtl), and skip the dependency otherwise.
	if (isPublicShare()) {
		return null
	}

	try {
		// Validate input
		if (!filePath || filePath.trim().length === 0) {
			return null
		}

		// Get the directory path and filename
		const pathParts = filePath.split('/')
		filename = pathParts.pop()
		const dirPath = pathParts.join('/') || '/'

		// Validate filename after splitting
		if (!filename || filename.trim().length === 0) {
			return null
		}

		// Normalize dirPath: remove leading slash and handle root case
		normalizedDirPath = dirPath === '/' ? '' : dirPath.replace(/^\//, '')

		// Check if this is a texture/image file - these are often in subdirectories
		const fileExt = (filename.split('.').pop() || '').toLowerCase()
		const isImageFile = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'tga', 'tiff', 'webp'].includes(fileExt)

		// First, try to find the file directly by full path (for dependency files like MTL)
		// Skip direct lookup for image files as they're often in subdirectories, avoiding unnecessary 404s
		const fullPath = normalizedDirPath ? `${normalizedDirPath}/${filename}` : filename
		if (!isImageFile) {
			try {
				const findUrl = generateUrl('/apps/threedviewer/api/files/find') + `?path=${encodeURIComponent(fullPath)}`
				const findResponse = await fetch(findUrl, { signal })

				if (findResponse.ok) {
					const fileData = await findResponse.json()
					if (fileData && fileData.id) {
						logger.debug('MultiFileHelpers', 'Found the dependency by path', { path: fullPath, id: fileData.id })
						return { id: fileData.id, subdir: null, version: versionOf(fileData) }
					}
				} else {
					logger.debug('MultiFileHelpers', 'No dependency at that exact path', { path: fullPath, status: findResponse.status })
				}
			} catch (findError) {
				// If direct path lookup fails, continue with directory listing
				logger.debug('MultiFileHelpers', 'Direct path lookup failed, falling back to the folder listing', findError)
			}
		}

		throwIfAborted(signal)
		// The model's folder, listed once for every lookup in a load
		const listing = await listFolder(normalizedDirPath)
		let files = listing.files
		const folders = listing.folders
		const listingSucceeded = listing.ok
		if (listingSucceeded) {
			logger.debug('MultiFileHelpers', 'Listed the model folder', { folder: normalizedDirPath, files: files.map(f => f?.name ?? f) })
		}

		logger.debug('MultiFileHelpers', 'Looking for a dependency', { filename, folder: normalizedDirPath })

		// Ensure files is an array before using .find()
		if (!Array.isArray(files)) {
			files = []
		}

		// Find the file by name (case-insensitive to handle Windows/Linux differences)
		let file = files.find(f => f?.name && f.name.toLowerCase() === filename.toLowerCase())

		// If not found in root, search in subdirectories (like "Texture", "textures", "images", etc.)
		// `foundInSubdir` tracks which subdirectory the file was discovered in
		// so callers can preserve the original directory structure (e.g., for ZIP exports).
		let foundInSubdir = null
		if (!file) {
			logger.debug('MultiFileHelpers', 'Not in the model folder, checking its subdirectories', {
				subdirectories: folders.map(d => d?.name ?? d?.path ?? d),
			})

			// First, search in folders returned by the API
			for (const subdir of folders) {
				throwIfAborted(signal)
				try {
					const subdirPath = subdir.path || (normalizedDirPath ? `${normalizedDirPath}/${subdir.name}` : subdir.name)
					const subdirListing = await listFolder(subdirPath)
					if (subdirListing.ok) {
						file = subdirListing.files.find(f => f?.name && f.name.toLowerCase() === filename.toLowerCase())

						if (file) {
							foundInSubdir = subdir.name
							logger.debug('MultiFileHelpers', 'Found the dependency in a subdirectory', { subdir: subdir.name, filename })
							break
						}
					}
				} catch (subdirError) {
					logger.warn('MultiFileHelpers', 'Error searching a subdirectory', { subdir: subdir?.name, error: subdirError })
				}
			}
		}

		// If still not found, try the conventional texture directory names.
		if (!file) {
			const found = await findInCommonTextureDirs(filename, normalizedDirPath, listingSucceeded ? folders : null, signal)
			if (found) {
				return found
			}
		}

		if (!file) {
			// A model naming a file that is not there is the caller's to report — it
			// collects them into missingFiles and shows them once, rather than per lookup.
			logger.debug('MultiFileHelpers', 'No such dependency', { filename, available: files.map(f => f?.name ?? f) })
		}

		return file ? { id: file.id, subdir: foundInSubdir, version: versionOf(file) } : null
	} catch (error) {
		if (signal?.aborted) {
			return null
		}
		logger.warn('MultiFileHelpers', 'Unexpected error resolving a dependency path', { filePath, error })

		// The listing has its own error handling, so reaching here means something
		// unexpected went wrong. The conventional directories are still worth one pass:
		// with no listing to trust, every candidate is tried rather than only the
		// folders known to exist.
		return await findInCommonTextureDirs(filename, normalizedDirPath, null, signal)
	}
}

// The image types the folder fallback (fetchFbxDependencies) takes from a model's folder
const FOLDER_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'tga', 'tif', 'tiff', 'bmp', 'gif']
const IMAGE_ENDING = `\\.(?:${FOLDER_IMAGE_EXTENSIONS.join('|')})(?![a-z0-9])`
// A name ending in one of them, in a document's text
const NAMES_AN_IMAGE = new RegExp(IMAGE_ENDING, 'i')
// The same among a binary's bytes, with three name characters before the dot: compressed
// arrays are close to random and hold a bare ".jpg" about nine times a GiB, this 64 times less
const NAMES_AN_IMAGE_IN_BYTES = new RegExp(`[A-Za-z0-9_-]{3}${IMAGE_ENDING}`, 'i')

/**
 * Names exporters conventionally use for a texture directory the model does not mention.
 *
 * Both cases are listed because the lookup is by exact path when the listing is
 * unavailable; where a listing exists, matching against it is case-insensitive anyway.
 */
const COMMON_TEXTURE_DIRS = [
	'textures', 'texture', 'Texture', 'TEXTURE', 'TEXTURES',
	'images', 'image', 'Image', 'IMAGE',
	'tex', 'Tex', 'TEX',
	'maps', 'map', 'Map', 'MAP',
]

/**
 * Look for a file in the texture directories a model is likely to keep it in.
 *
 * A model often names `wood.png` for a file that lives in `textures/wood.png`, and the
 * declaration gives no way to know that. This is the guess of last resort — bounded to
 * the directories that actually exist wherever the caller could find that out.
 *
 * @param {string} filename - basename to look for
 * @param {string} dirPath - directory holding the model, without a leading slash
 * @param {object[]|null} folders - subdirectories known to exist, or null if unknown
 * @param {AbortSignal} [signal] - ends the search
 * @return {Promise<{id: number, subdir: string, version: string|undefined}|null>} the file, or null
 */
async function findInCommonTextureDirs(filename, dirPath, folders, signal) {
	let candidates = COMMON_TEXTURE_DIRS

	// Knowing the folder listing turns sixteen speculative requests into only the ones
	// that can succeed — and into none at all when the model has no subdirectories.
	if (folders !== null) {
		const existing = new Set(folders.map(folder => (folder?.name || '').toLowerCase()))
		candidates = candidates.filter(dir => existing.has(dir.toLowerCase()))
	}

	if (candidates.length === 0) {
		return null
	}

	logger.debug('MultiFileHelpers', 'Trying conventional texture directories', { filename, dirPath, candidates })

	for (const textureDir of candidates) {
		if (signal?.aborted) {
			return null
		}
		const textureDirPath = dirPath ? `${dirPath}/${textureDir}` : textureDir
		try {
			const findUrl = generateUrl('/apps/threedviewer/api/files/find')
				+ `?path=${encodeURIComponent(`${textureDirPath}/${filename}`)}`
			const response = await fetch(findUrl, { signal })

			if (response.ok) {
				const fileData = await response.json()
				if (fileData?.id) {
					logger.info('MultiFileHelpers', 'Found file in a texture directory', { textureDir, filename, id: fileData.id })
					return { id: fileData.id, subdir: textureDir, version: versionOf(fileData) }
				}
			}
		} catch (findError) {
			// One unreachable candidate should not stop the others.
			logger.debug('MultiFileHelpers', 'Texture directory lookup failed', { textureDirPath, error: findError })
		}
	}

	logger.debug('MultiFileHelpers', 'Not in any conventional texture directory', { filename })

	return null
}

/**
 * Where to fetch a companion file the model names, in whichever context we are in.
 *
 * Two different questions behind one call. Signed in, a name has to become a file id
 * first, through the file-listing API. On a public share that API is unreachable, so the
 * name *is* the handle: the server resolves it against the model's own declarations,
 * which is why the model's id has to travel with it.
 *
 * @param {number} modelFileId - id of the model that declared the dependency
 * @param {string} refPath - dependency path as written in the model, subdirectory and all
 * @param {string} dirPath - directory holding the model (authenticated lookups only)
 * @param {AbortSignal} [signal] - the load's
 * @return {Promise<{url: string, cacheId: ?number, version: string|undefined, subdir: string|null}|null>}
 *         null when the dependency cannot be located at all
 * @throws {DOMException} An AbortError once the load has ended: the file is not missing
 */
async function locateDependency(modelFileId, refPath, dirPath, signal) {
	throwIfAborted(signal)
	// The public route takes a plain filename; the server remembers which subdirectory
	// the model pointed at.
	const name = refPath.replace(/\\/g, '/').split('/').pop()
	const publicUrl = buildPublicDepUrl(modelFileId, name)
	if (publicUrl) {
		// Not cached: neither its id nor its version is known here
		return { url: publicUrl, cacheId: null, version: undefined, subdir: null }
	}

	const lookup = await getFileIdByPath(dirPath ? `${dirPath}/${refPath}` : refPath, signal)
	throwIfAborted(signal)
	if (!lookup) {
		return null
	}

	return { url: buildFileUrl(lookup.id), cacheId: lookup.id, version: lookup.version, subdir: lookup.subdir }
}

/**
 * Parse OBJ file content to find referenced MTL files
 *
 * An absolute or `file:` path, or a relative one that climbs above the model's folder,
 * falls back to the material's bare name beside the model, which is what the server's
 * resolver serves for it.
 *
 * @param {string} objContent - Text content of OBJ file
 * @return {string[]} - Array of MTL filenames
 */
export function parseObjMaterialFiles(objContent) {
	// Match lines like: mtllib material.mtl
	const matches = [...objContent.matchAll(/^[^\S\r\n]*mtllib[^\S\r\n]+(.*?)$/gm)]
	const names = matches.map((capture) => {
		const value = asciiTrim(capture[1])
		return fallsBackToName(value) ? nameOnlyRef(value) : value
	})
	return [...new Set(names.filter(Boolean))]
}

/**
 * The path one MTL map statement names, from what follows its keyword.
 *
 * Options always begin with a dash and come before the path, `map_Kd -bm 0.3 wood.png`,
 * so a value starting with one names the path as its final token; otherwise the whole
 * value is the path, since file names may hold spaces. Mirrors candidatePaths() in
 * lib/Service/ModelDependencyResolver.php.
 *
 * @param {string} value - the statement after its keyword
 * @return {string} the path as written, trimmed
 */
export function mtlMapPath(value) {
	const trimmed = asciiTrim(value)
	if (!trimmed.startsWith('-')) {
		return trimmed
	}
	return trimmed.split(/[ \t\n\r\v\f]+/).pop()
}

/**
 * The texture paths an MTL's maps name, each relative to the model's folder.
 *
 * A map is relative to the MTL that names it, so its path is joined to the MTL's folder
 * before it is normalised, exactly as objDependencies() in
 * lib/Service/ModelDependencyResolver.php does: `mats/chair.mtl` naming
 * `../textures/wood.png` is `textures/wood.png`, and naming `wood.png` is
 * `mats/wood.png`. An absolute or `file:` path, or one that climbs above the model's
 * folder once joined, is its bare name beside the model; a remote one, or one that is no
 * file name at all, is left out. So the client asks for the files the server serves.
 *
 * @param {string} mtlContent - Text content of the MTL
 * @param {string} materialRef - What the OBJ's mtllib named the MTL by
 * @return {string[]} Normalised paths, deduplicated, in the MTL's order
 */
export function parseMtlTexturePaths(mtlContent, materialRef) {
	const directory = materialDirectory(normaliseRef(materialRef))
	// map_Kd texture.jpg, map_Ka ambient.png, bump normal.jpg, refl env.jpg
	const matches = [...mtlContent.matchAll(/^[^\S\r\n]*(?:map_[A-Za-z0-9_]+|bump|refl)[^\S\r\n]+(.*?)$/gm)]
	const paths = matches
		.map((capture) => normaliseRef(mtlMapPath(capture[1]), directory))
		.filter((path) => path !== null)
	return [...new Set(paths)]
}

/**
 * Find a file by its exact path below the model's folder, signed in. On a public share
 * there is no lookup by path, and the share's route serves names only.
 *
 * @param {string} path - Path relative to the model's folder
 * @param {string} dirPath - Directory holding the model
 * @param {AbortSignal} [signal] - the load's
 * @return {Promise<{url: string, cacheId: number, version: string|undefined, subdir: null}|null>} the file, or null
 */
async function locateExactPath(path, dirPath, signal) {
	if (isPublicShare()) {
		return null
	}
	const dir = String(dirPath ?? '').replace(/^\/+|\/+$/g, '')
	try {
		const response = await fetch(generateUrl('/apps/threedviewer/api/files/find')
			+ `?path=${encodeURIComponent(dir ? `${dir}/${path}` : path)}`, { signal })
		if (!response.ok) {
			return null
		}
		const data = await response.json()
		return data?.id ? { url: buildFileUrl(data.id), cacheId: data.id, version: versionOf(data), subdir: null } : null
	} catch {
		return null
	}
}

/**
 * The image files a COLLADA document names: the `<init_from>` of each `<image>`, as
 * COLLADA 1.4 writes it, or the `<ref>` inside it, as 1.5 does.
 *
 * Only inside `<image>`: a 1.4 effect also has `<surface><init_from>img</init_from>`,
 * which holds the *id* of an `<image>`, not a file. Blender, SketchUp and OpenCOLLADA
 * all write it, and taking it for a file made every textured model they export look like
 * it was missing a companion.
 *
 * A forward scan with indexOf rather than a regular expression: a pattern that skips to
 * the next `>` from every `<init_from` is quadratic on a document without one, and this
 * runs on the Files page for every COLLADA file in a folder.
 *
 * @param {string} content - Raw document text
 * @return {string[]} The values as written, in document order
 */
function colladaImageFiles(content) {
	const lower = content.toLowerCase()
	const values = []
	// The first <init_from at or after the last search, kept across <image> blocks: a
	// search per block would run to the end of the document each time, which is
	// quadratic in a document of many images without one. -1 once there is none left.
	let nextInit = -2
	let at = 0
	for (;;) {
		const start = lower.indexOf('<image', at)
		if (start === -1) {
			break
		}
		// <image>, <image id=…>, not <imager> or <image_…>
		if (!/[\s/>]/.test(lower.charAt(start + 6))) {
			at = start + 6
			continue
		}
		const openEnd = lower.indexOf('>', start)
		if (openEnd === -1) {
			break
		}
		if (lower.charAt(openEnd - 1) === '/') {
			// <image …/>: no file
			at = openEnd + 1
			continue
		}
		const close = lower.indexOf('</image', openEnd)
		if (close === -1) {
			break
		}
		// Each <init_from> of this image: its text (1.4), or the text of its <ref> (1.5)
		let p = openEnd + 1
		for (;;) {
			if (nextInit !== -1 && nextInit < p) {
				nextInit = lower.indexOf('<init_from', p)
			}
			const init = nextInit
			if (init === -1 || init >= close) {
				break
			}
			const tagEnd = lower.indexOf('>', init)
			if (tagEnd === -1 || tagEnd >= close) {
				break
			}
			let textStart = tagEnd + 1
			let textEnd = lower.indexOf('<', textStart)
			if (textEnd !== -1 && textEnd < close && content.slice(textStart, textEnd).trim() === ''
				&& lower.startsWith('<ref', textEnd) && /[\s/>]/.test(lower.charAt(textEnd + 4))) {
				const refEnd = lower.indexOf('>', textEnd)
				if (refEnd === -1 || refEnd >= close) {
					break
				}
				textStart = refEnd + 1
				textEnd = lower.indexOf('<', textStart)
			}
			if (textEnd === -1 || textEnd > close) {
				break
			}
			values.push(content.slice(textStart, textEnd))
			p = textEnd
		}
		at = close + 7
	}
	return values
}

/**
 * Decode XML's predefined entities and character references, as a value may hold them.
 *
 * @param {string} text - As written in the document
 * @return {string} The text it stands for
 */
function decodeXmlEntities(text) {
	return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(quot|apos|amp|lt|gt));/gi, (whole, hex, dec, name) => {
		if (name) {
			return { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>' }[name.toLowerCase()]
		}
		const code = hex ? parseInt(hex, 16) : parseInt(dec, 10)
		return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : whole
	})
}

/**
 * The value of one attribute in the inside of a start tag, read attribute by attribute,
 * so a name inside another attribute's value is never taken for one. Linear in the tag.
 * Mirrors attributeValue() in lib/Service/ModelDependencyResolver.php.
 *
 * @param {string} tag - What follows the element name, up to its closing `>`
 * @param {string} wanted - Attribute name, lower case
 * @return {?string} Its raw value, or null when the tag has none
 */
function attributeValue(tag, wanted) {
	const isBlank = char => char === ' ' || char === '\t' || char === '\r' || char === '\n' || char === '\f'
	let i = 0
	while (i < tag.length) {
		while (i < tag.length && (isBlank(tag[i]) || tag[i] === '/')) {
			i++
		}
		if (i >= tag.length) {
			break
		}
		const nameStart = i
		while (i < tag.length && !isBlank(tag[i]) && !'=/>'.includes(tag[i])) {
			i++
		}
		const name = tag.slice(nameStart, i)
		while (i < tag.length && isBlank(tag[i])) {
			i++
		}
		if (i >= tag.length || tag[i] !== '=') {
			if (i === nameStart) {
				i++
			}
			continue
		}
		i++
		while (i < tag.length && isBlank(tag[i])) {
			i++
		}
		if (i >= tag.length) {
			break
		}
		let value
		const quote = tag[i]
		if (quote === '"' || quote === "'") {
			const close = tag.indexOf(quote, i + 1)
			if (close === -1) {
				return null
			}
			value = tag.slice(i + 1, close)
			i = close + 1
		} else {
			const valueStart = i
			while (i < tag.length && !isBlank(tag[i])) {
				i++
			}
			value = tag.slice(valueStart, i)
		}
		if (name.toLowerCase() === wanted) {
			return value
		}
	}
	return null
}

/**
 * The image paths each X3D `<ImageTexture>` names in its `url`, the only texture node
 * the X3D loader reads. Not every `url`: an Anchor's `#Top`, an Inline's scene, an
 * AudioClip or a Script are no textures, and declaring them made a model that names any
 * of them look like it was missing a companion.
 *
 * `url` is an MFString, written `url='"a.png" "b.png"'` or, entity-encoded,
 * `url="&quot;a.png&quot;"`, a list of alternatives in order; some exporters write a
 * bare `url="a.png"`. A forward scan, linear in the document.
 *
 * @param {string} content - Raw document text
 * @return {string[]} The paths as written, in document order
 */
function x3dTextureUrls(content) {
	const lower = content.toLowerCase()
	const values = []
	let at = 0
	for (;;) {
		const start = lower.indexOf('<imagetexture', at)
		if (start === -1) {
			break
		}
		at = start + 13
		if (!/[\s/>]/.test(lower.charAt(at))) {
			// <ImageTexture3D>, <ImageTextureAtlas>: not what the loader reads
			continue
		}
		// The start tag, up to the first > outside a quoted value
		let quote = null
		let end = at
		for (; end < content.length; end++) {
			const char = content[end]
			if (quote) {
				if (char === quote) {
					quote = null
				}
			} else if (char === '"' || char === "'") {
				quote = char
			} else if (char === '>') {
				break
			}
		}
		if (end >= content.length) {
			// A start tag that never closes: nothing after it is a tag either
			break
		}
		const url = attributeValue(content.slice(at, end), 'url')
		at = end + 1
		if (url === null) {
			continue
		}
		// Split and trimmed on the ASCII blanks alone, as the server's preg_split('/\s+/') does
		const list = asciiTrim(decodeXmlEntities(url))
		const quoted = [...list.matchAll(/"([^"]*)"/g)].map(match => match[1])
		pushAll(values, quoted.length > 0 || list.includes('"') ? quoted : list.split(/[ \t\n\r\v\f]+/))
	}
	return values
}

/**
 * A URI-encoded reference, as COLLADA, X3D and glTF write theirs, as the name to ask for.
 *
 * Decoded first, as the server decodes before it normalises. A file: URL is the
 * exception: nameOnlyRef decodes its name, and decoding twice would turn a literal %20
 * in a file name into a space. An absolute path or file: URL is then its bare name, and
 * so is a relative path that climbs above the model's folder, `../../maps/wood.png`, whose
 * folders are not followed either; any other scheme is no companion, and any other
 * relative path is kept as decoded: signed in, it is looked up as written, and the server
 * collapses it.
 *
 * @param {string} raw - the reference as the document wrote it, entities decoded
 * @return {string|null} the name or relative path to ask for, or null when there is none
 */
function uriReference(raw) {
	const value = asciiTrim(raw)
	const decoded = isFileUrl(value) ? value : percentDecoded(value)
	// C:\textures\wood.png, /home/anna/wood.png, file:///C:/wood.png, ../../wood.png: by
	// name, beside the model, as the server's resolver serves it
	if (fallsBackToName(decoded)) {
		return nameOnlyRef(decoded)
	}
	// Any other scheme means it is not a file beside the model: data:, http:, https:.
	if (decoded === '' || hasScheme(decoded)) {
		return null
	}
	return decoded
}

/**
 * Texture paths a COLLADA or X3D document declares, in document order.
 *
 * Matched by scanning rather than parsed with DOMParser: only the paths are needed,
 * and the document comes from whoever uploaded it. The server applies the same rules in
 * ModelDependencyResolver, which is what actually gates the public route — this is the
 * client half, so it knows which names to ask for.
 *
 * @param {string} content - Raw document text
 * @param {string} extension - "dae" or "x3d"
 * @return {string[]} Declared relative paths, deduplicated, embedded and remote dropped
 */
export function parseXmlModelDependencies(content, extension) {
	if (typeof content !== 'string' || content === '') {
		return []
	}

	const found = new Set()
	const push = (raw) => {
		const ref = uriReference(raw)
		if (ref !== null) {
			found.add(ref)
		}
	}

	if (extension === 'dae') {
		colladaImageFiles(content).map(decodeXmlEntities).forEach(push)
	} else if (extension === 'x3d') {
		x3dTextureUrls(content).forEach(push)
	}

	return [...found]
}

/**
 * Parse GLTF JSON to find referenced binary buffers and textures
 *
 * glTF percent-encodes its URIs, and they go through the same rule as COLLADA's and
 * X3D's (uriReference): decoded, an absolute path or file: URL reduced to its bare name,
 * embedded data: and remote URIs dropped. So the client asks for the names the server's
 * resolver serves.
 *
 * @param {object} gltfJson - Parsed GLTF JSON
 * @return {object} - Object with buffers and images arrays
 */
export function parseGltfDependencies(gltfJson) {
	const dependencies = {
		buffers: [],
		images: [],
	}

	for (const [section, out] of [[gltfJson?.buffers, dependencies.buffers], [gltfJson?.images, dependencies.images]]) {
		if (!Array.isArray(section)) {
			continue
		}
		for (const entry of section) {
			if (typeof entry?.uri !== 'string') {
				continue
			}
			const ref = uriReference(entry.uri)
			if (ref !== null) {
				out.push(ref)
			}
		}
	}

	return dependencies
}

/**
 * Fetch OBJ dependencies (MTL files and their textures)
 * Uses our secure API endpoint
 *
 * @param {string} objContent - Text content of OBJ file
 * @param {string} baseFilename - Base filename of the OBJ (e.g., "model.obj")
 * @param {number} fileId - File ID of the main OBJ file
 * @param {string} dirPath - Directory path (e.g., "/models")
 * @param {CompanionLoad} [load] - The load they are for
 * @return {Promise<object>} - Object with { found: File[], missing: string[] }
 */
export async function fetchObjDependencies(objContent, baseFilename, fileId, dirPath, load = {}) {
	const dependencies = []
	const missingFiles = []

	// Parse MTL references
	const mtlFiles = parseObjMaterialFiles(objContent)

	if (mtlFiles.length === 0) {
		logger.info('MultiFileHelpers', ' No MTL files referenced in OBJ')
		return { found: dependencies, missing: missingFiles }
	}

	logger.info('MultiFileHelpers', ' Found MTL files:', mtlFiles)

	// Fetch all MTL files
	const mtlPromises = mtlFiles.map(async (mtlFilename) => {
		try {
			const mtlLocation = await locateDependency(fileId, mtlFilename, dirPath, load.signal)

			if (!mtlLocation) {
				logger.warn('MultiFileHelpers', ' Could not find file ID for MTL:', mtlFilename)
				missingFiles.push(mtlFilename)
				return []
			}

			const file = await fetchFileFromUrl(mtlLocation.url, mtlFilename, 'model/mtl', { fileId: mtlLocation.cacheId, version: mtlLocation.version, modelId: fileId, ...load })
			if (mtlLocation.subdir) {
				file._relativePath = `${mtlLocation.subdir}/${mtlFilename}`
			}
			logger.info('MultiFileHelpers', ' Fetched MTL:', mtlFilename)

			// Textures are named by the material, not by the OBJ, so this chain only
			// becomes visible once the MTL itself is in hand.
			// Each relative to the MTL's folder, as the server resolves them.
			const texturePaths = parseMtlTexturePaths(await file.text(), mtlFilename)

			const texturePromises = texturePaths.map(async (texPath) => {
				const texFilename = texPath.split('/').pop()
				try {
					// Signed in, where the MTL says first; then by name, beside the model or
					// in its subfolders, as exporters often name a texture they moved. On a
					// share the name is the handle, and the server resolves it the same way.
					const exact = texPath.includes('/') ? await locateExactPath(texPath, dirPath, load.signal) : null
					const texLocation = exact ?? await locateDependency(fileId, texFilename, dirPath, load.signal)

					if (!texLocation) {
						logger.warn('MultiFileHelpers', ' Could not find file ID for texture:', texFilename)
						missingFiles.push(texFilename)
						return null
					}

					const texFile = await fetchFileFromUrl(texLocation.url, texFilename, 'application/octet-stream', { fileId: texLocation.cacheId, version: texLocation.version, modelId: fileId, ...load })
					if (exact) {
						texFile._relativePath = texPath
					} else if (texLocation.subdir) {
						texFile._relativePath = `${texLocation.subdir}/${texFilename}`
					}
					logger.info('MultiFileHelpers', ' Fetched texture:', texFilename, texLocation.subdir ? `(in ${texLocation.subdir}/)` : '')
					return texFile
				} catch (err) {
					if (load.signal?.aborted) {
						return null
					}
					// A texture the share will not serve, or one that is simply gone:
					// either way the geometry still renders, just untextured.
					logger.warn('MultiFileHelpers', ' Failed to fetch texture:', texFilename, err)
					missingFiles.push(texFilename)
					return null
				}
			})

			const textures = getFulfilledValues(await Promise.allSettled(texturePromises))

			return [file, ...textures]
		} catch (err) {
			if (load.signal?.aborted) {
				return []
			}
			logger.warn('MultiFileHelpers', ' Failed to fetch MTL:', mtlFilename, err)
			missingFiles.push(mtlFilename)
			return []
		}
	})

	const results = await Promise.allSettled(mtlPromises)
	const allFiles = getFulfilledValues(results, false).flatMap(r => r)

	return { found: allFiles, missing: missingFiles }
}

/**
 * Fetch the textures a COLLADA or X3D document declares.
 *
 * Mirrors fetchGltfDependencies: the document names its files, so they resolve without
 * the folder listing that fetchFbxDependencies relies on — and that listing needs a
 * session, which is why these formats render untextured on a public share.
 *
 * @param {string} content - Raw document text
 * @param {string} extension - "dae" or "x3d"
 * @param {number} fileId - File id of the model
 * @param {string} dirPath - Directory holding the model
 * @param {CompanionLoad} [load] - The load they are for
 * @return {Promise<{found: File[], missing: string[]}>} Fetched dependencies
 */
export async function fetchXmlDependencies(content, extension, fileId, dirPath, load = {}) {
	return fetchDeclaredDependencies(parseXmlModelDependencies(content, extension), extension, fileId, dirPath, load)
}

/**
 * Fetch the textures an FBX or 3DS names in its binary structures.
 *
 * These were the last two formats resolving their textures by listing the model's folder
 * and taking every image in it, which needs a session — so they rendered untextured on a
 * public share. Parsed, they resolve by declaration like every other format, and the
 * request set narrows to what the model actually points at.
 *
 * @param {ArrayBuffer|Uint8Array} buffer - Raw bytes of the model
 * @param {string} extension - "fbx" or "3ds"
 * @param {number} fileId - File id of the model
 * @param {string} dirPath - Directory holding the model
 * @param {CompanionLoad} [load] - The load they are for
 * @return {Promise<{found: File[], missing: string[], embedded: string[]}>} Fetched dependencies, and the textures the model embeds
 */
export async function fetchBinaryDependencies(buffer, extension, fileId, dirPath, load = {}) {
	const { declared, embedded } = extension === 'fbx'
		? parseFbxTextures(buffer)
		: { declared: parse3dsDependencies(buffer), embedded: [] }

	const result = await fetchDeclaredDependencies(declared, extension, fileId, dirPath, load)
	// Textures the model carries inside it are not looked up, and say the parser
	// understood the document, which the caller's folder-listing fallback relies on.
	return { ...result, embedded }
}

/**
 * Fetch every companion file a model declared, by the name it declared.
 *
 * Shared by the formats that name their dependencies — XML documents and the binary
 * ones. Signed in, `locateDependency` turns each name into a file id; on a share it
 * becomes a request to the token-keyed route, where the model's own declarations are
 * what authorise it.
 *
 * @param {string[]} declared - Relative paths as the model wrote them
 * @param {string} label - Format name, for logging
 * @param {number} fileId - File id of the model
 * @param {string} dirPath - Directory holding the model
 * @param {CompanionLoad} load - The load they are for
 * @return {Promise<{found: File[], missing: string[]}>} Fetched dependencies
 */
async function fetchDeclaredDependencies(declared, label, fileId, dirPath, load) {
	const missingFiles = []

	logger.info('MultiFileHelpers', ` ${label.toUpperCase()} declares ${declared.length} texture(s)`, declared)

	const results = await Promise.allSettled(declared.map(async (ref) => {
		try {
			const location = await locateDependency(fileId, ref, dirPath, load.signal)
			if (!location) {
				// An X3D url lists alternatives, and an exporter can name a texture that
				// was never shipped, so a miss is reported rather than thrown.
				missingFiles.push(ref)
				return null
			}
			// The loader matches these against the paths written in the model, so the
			// declared name is kept rather than just the basename.
			const name = ref.split('/').pop()
			const file = await fetchFileFromUrl(location.url, name, 'application/octet-stream', { fileId: location.cacheId, version: location.version, modelId: fileId, ...load })
			if (ref.includes('/')) {
				file._relativePath = ref
			} else if (location.subdir) {
				file._relativePath = `${location.subdir}/${ref}`
			}
			return file
		} catch (err) {
			if (load.signal?.aborted) {
				return null
			}
			logger.warn('MultiFileHelpers', ` Failed to fetch ${label} texture:`, ref, err)
			missingFiles.push(ref)
			return null
		}
	}))

	return { found: getFulfilledValues(results), missing: missingFiles }
}

/**
 * Fetch GLTF dependencies (binary buffers and textures)
 * Uses our secure API endpoint
 *
 * @param {string} gltfContent - Text content of GLTF file
 * @param {string} baseFilename - Base filename of the GLTF (e.g., "model.gltf")
 * @param {number} fileId - File ID of the main GLTF file
 * @param {string} dirPath - Directory path
 * @param {CompanionLoad} [load] - The load they are for
 * @return {Promise<object>} - Object with { found: File[], missing: string[] }
 */
export async function fetchGltfDependencies(gltfContent, baseFilename, fileId, dirPath, load = {}) {
	const dependencies = []
	const missingFiles = []

	try {
		const gltfJson = JSON.parse(gltfContent)
		const deps = parseGltfDependencies(gltfJson)

		logger.info('MultiFileHelpers', ' GLTF dependencies:', deps)

		// Buffers and images resolve identically — both are URIs the glTF declares,
		// relative to the document.
		const fetchDeclared = async (uri, label) => {
			try {
				const location = await locateDependency(fileId, uri, dirPath, load.signal)

				if (!location) {
					logger.warn('MultiFileHelpers', ` Could not find file ID for ${label}:`, uri)
					missingFiles.push(uri)
					return null
				}

				// The loader matches these against the URIs in the document, so the file
				// keeps the declared name, not just its basename.
				const name = uri.split('/').pop()
				const file = await fetchFileFromUrl(location.url, name, 'application/octet-stream', { fileId: location.cacheId, version: location.version, modelId: fileId, ...load })
				// GLTF URIs already encode the relative path, so use that directly
				if (uri.includes('/')) {
					file._relativePath = uri
				} else if (location.subdir) {
					file._relativePath = `${location.subdir}/${uri}`
				}
				logger.info('MultiFileHelpers', ` Fetched ${label}:`, uri)
				return file
			} catch (err) {
				if (load.signal?.aborted) {
					return null
				}
				logger.warn('MultiFileHelpers', ` Failed to fetch ${label}:`, uri, err)
				missingFiles.push(uri)
				return null
			}
		}

		const results = await Promise.allSettled([
			...deps.buffers.map(uri => fetchDeclared(uri, 'buffer')),
			...deps.images.map(uri => fetchDeclared(uri, 'image')),
		])
		pushAll(dependencies, getFulfilledValues(results))

	} catch (err) {
		console.error('[MultiFileHelpers] Error parsing GLTF:', err)
	}

	return { found: dependencies, missing: missingFiles }
}

/**
 * Fetch FBX dependencies (texture files)
 * FBX files often reference external textures
 *
 * @param {string} baseFilename - Base filename of the FBX (e.g., "model.fbx")
 * @param {number} fileId - File ID of the main FBX file
 * @param {string} dirPath - Directory path (e.g., "/models")
 * @param {CompanionLoad} load - The load they are for
 * @return {Promise<object>} - Object with { found: File[], missing: string[] }
 */
async function fetchFbxDependencies(baseFilename, fileId, dirPath, { signal, onReceived }) {
	const dependencies = []
	const missingFiles = [] // FBX/3DS speculatively loads all textures, so missing is usually empty

	const textureExtensions = FOLDER_IMAGE_EXTENSIONS
	const visited = new Set()

	// Strip leading slash from the model's root directory so we can compute
	// each texture's path relative to it (used for preserving structure in ZIP).
	const rootDir = (dirPath || '').replace(/^\//, '')

	const collectTexturesFromFolder = async (folderPath) => {
		const normalizedPath = folderPath ? folderPath.replace(/^\//, '') : ''
		const visitKey = normalizedPath || '/'
		if (signal?.aborted || visited.has(visitKey)) {
			return []
		}
		visited.add(visitKey)

		// Compute the subdirectory relative to the model's root directory.
		// e.g., if rootDir is "3D files/Eyeball" and normalizedPath is
		// "3D files/Eyeball/textures", relativeSubdir is "textures".
		let relativeSubdir = ''
		if (rootDir && normalizedPath.startsWith(rootDir + '/')) {
			relativeSubdir = normalizedPath.slice(rootDir.length + 1)
		} else if (!rootDir) {
			relativeSubdir = normalizedPath
		}

		// Listed once in a load: the lookups by name before this listed the same folders
		const { ok, files, folders } = await listFolder(normalizedPath)
		if (!ok || signal?.aborted) {
			return []
		}

		const imageFiles = files.filter(file => {
			const ext = (file.name?.split('.').pop() || '').toLowerCase()
			return textureExtensions.includes(ext)
		})

		logger.info('FBXDependencies', 'Found potential texture files', {
			folder: normalizedPath || '/',
			count: imageFiles.length,
			files: imageFiles.map(f => f.name),
		})

		const texturePromises = imageFiles.map(async (file) => {
			try {
				const url = generateUrl(`/apps/threedviewer/api/file/${file.id}`)
				const texResponse = await fetch(url, { signal })
				if (texResponse.ok) {
					const arrayBuffer = await readBody(texResponse, { signal, onBytes: newBytes(onReceived) })
					const ext = (file.name?.split('.').pop() || '').toLowerCase()
					const mimeType = `image/${ext === 'jpg' ? 'jpeg' : ext}`
					const blob = new Blob([arrayBuffer], { type: mimeType })
					const fileObj = new File([blob], file.name, { type: mimeType })
					// Attach relative path so ZIP export can preserve subdirectory layout.
					// This property is invisible to Three.js loaders that key off `file.name`.
					if (relativeSubdir) {
						fileObj._relativePath = `${relativeSubdir}/${file.name}`
					}
					return fileObj
				}
				return null
			} catch (err) {
				if (signal?.aborted) {
					return null
				}
				logger.warn('FBXDependencies', 'Failed to fetch texture', { filename: file.name, error: err })
				return null
			}
		})

		const results = await Promise.allSettled(texturePromises)
		const foundTextures = getFulfilledValues(results)

		for (const subfolder of folders) {
			const childPath = subfolder.path || (normalizedPath ? `${normalizedPath}/${subfolder.name}` : subfolder.name)
			if (childPath) {
				const childTextures = await collectTexturesFromFolder(childPath)
				pushAll(foundTextures, childTextures)
			}
		}

		return foundTextures
	}

	try {
		const initialTextures = await collectTexturesFromFolder(dirPath || '')
		pushAll(dependencies, initialTextures)

		logger.info('FBXDependencies', 'Found textures in directory tree', {
			count: dependencies.length,
			files: dependencies.map(f => f.name),
		})
	} catch (err) {
		logger.error('FBXDependencies', 'Error fetching FBX dependencies', err)
	}

	return { found: dependencies, missing: missingFiles }
}

/**
 * Load model with all dependencies
 * Main entry point for multi-file loading
 *
 * @param {number} fileId - File ID of the main model file
 * @param {string} filename - Filename (e.g., "model.obj")
 * @param {string} extension - File extension (e.g., "obj")
 * @param {string} dirPath - Directory path (e.g., "/models")
 * @return {Promise<object>} - Object with { mainFile: File, dependencies: File[] }
 */
/**
 * The layers and textures a loose USD stage names, and those its layers name in turn, found
 * where they say in the user's files (or by name beside the model) and fetched by id. Each
 * file keeps where it was found (`_relativePath`, for a ZIP export) and the keys the USD
 * loader packs it under (`_usdKeys`).
 *
 * On a public share only the images are asked for, each once by its name, which is how the
 * server serves a shared model's companions (ModelDependencyResolver::usdDependencies). A layer
 * is a model, which the server never serves for being named, so it is not asked for and is
 * reported missing; the stage opens without it.
 *
 * @param {ArrayBuffer} buffer - The stage
 * @param {string} filename - Its name, a path or not
 * @param {number} fileId - Its id
 * @param {string} dirPath - Its folder
 * @param {CompanionLoad} [load] - The load they are for
 * @return {Promise<{found: File[], missing: string[], skipped: string[]}>} The files; the
 *   paths, as the layers write them, of those not found; and of those MAX_USD_FILES kept
 *   from being looked for, which may well be there
 */
export async function fetchUsdDependencies(buffer, filename, fileId, dirPath, load = {}) {
	const rootName = filename.split('/').pop()
	// A File of its own for each path, which is marked with where it was found, over the same bytes
	const ownFile = (file, where) => file && Object.assign(
		new File([file], where.split('/').pop(), { type: file.type }),
		file._fromCache ? { _fromCache: true } : {},
	)
	// Two paths can find one file: a stage written on Windows may name it in two cases, and
	// a texture looked for by its name is found from any folder. Each file is downloaded once.
	const downloads = new Map()
	const fetchFile = async (where) => {
		const location = await locateDependency(fileId, where, dirPath, load.signal)
		if (!location) {
			return null
		}
		if (!downloads.has(location.url)) {
			downloads.set(location.url, fetchFileFromUrl(location.url, where.split('/').pop(), 'application/octet-stream', { fileId: location.cacheId, version: location.version, modelId: fileId, ...load }))
		}
		return ownFile(await downloads.get(location.url), where)
	}
	// A share's route takes a name: where the layer says and beside the model are one request
	const byName = new Map()
	const fetchShared = (where) => {
		const name = where.split('/').pop().toLowerCase()
		if (!byName.has(name)) {
			byName.set(name, fetchFile(where))
		}
		return byName.get(name).then((file) => ownFile(file, where))
	}
	// A layer is never asked for on a share, and is missing however many files the stage names
	const { files, missing, skipped } = isPublicShare()
		? await gatherUsdCompanions(rootName, new Uint8Array(buffer), fetchShared, { asks: (where) => !isUsdLayerPath(where) })
		: await gatherUsdCompanions(rootName, new Uint8Array(buffer), fetchFile)
	if (missing.length > 0) {
		logger.warn('MultiFileHelpers', 'USD companions not found', missing)
	}
	if (skipped.length > 0) {
		logger.warn('MultiFileHelpers', 'USD companions not looked for: the stage names more than the viewer fetches', skipped)
	}
	return {
		found: files.map(({ path, keys, file }) => Object.assign(file, { _relativePath: path, _usdKeys: keys })),
		missing,
		skipped,
	}
}

/**
 * Whether a model names an image file anywhere in it: a ".png" or ".JPG" ending a name,
 * in its text or in the strings of its binary structures. The folder fallback downloads
 * the images a model's folder holds so the loader can match them to the names the model
 * uses; a model that names none has nothing they could stand in for.
 *
 * @param {string|ArrayBuffer|Uint8Array} source - The model's text or bytes
 * @return {boolean} True when an image file name appears in it
 */
export function namesAnImage(source) {
	if (typeof source === 'string') {
		return NAMES_AN_IMAGE.test(source)
	}
	// Binary: a hedge for a file the parser could not walk, see loadModelWithDependencies
	const view = source instanceof Uint8Array ? source : new Uint8Array(source)
	// Read in slices, as latin1 so each byte is one character; a slice overlaps the next
	// by a name's ending so one split across the boundary is still seen
	const SLICE = 1 << 20
	const decoder = new TextDecoder('latin1')
	for (let at = 0; at < view.length; at += SLICE) {
		if (NAMES_AN_IMAGE_IN_BYTES.test(decoder.decode(view.subarray(at, Math.min(view.length, at + SLICE + 10))))) {
			return true
		}
	}
	return false
}

/**
 * Fetch a model and the files it names, its folder listings shared by every lookup in it.
 *
 * @param {number} fileId - The model's id
 * @param {string} filename - Its name, a path or not
 * @param {string} extension - Its extension
 * @param {string} dirPath - Its folder
 * @param {object} [options] - How it is loaded
 * @param {AbortSignal} [options.signal] - Stops it: it rejects with an AbortError
 * @param {function(number, number): void} [options.onModelBytes] - Told how many bytes of the
 *   model have arrived, and of how many, 0 when the server did not say
 * @param {function(number): void} [options.onCompanionBytes] - Told how many bytes of the files
 *   it names have arrived, over them all; 0 as they are about to be looked for
 * @param {Response} [options.response] - The model's own download, when it is not the file as
 *   it is now but an earlier version, already asked for
 * @return {Promise<object>} The model and its files, see loadWithDependencies
 */
export function loadModelWithDependencies(fileId, filename, extension, dirPath, options = {}) {
	return withSharedListings(() => loadWithDependencies(fileId, filename, extension, dirPath, options))
}

/**
 * @param {number} fileId - The model's id
 * @param {string} filename - Its name, a path or not
 * @param {string} extension - Its extension
 * @param {string} dirPath - Its folder
 * @param {object} options - How it is loaded, see loadModelWithDependencies
 * @param {AbortSignal} [options.signal] - Stops it
 * @param {function(number, number): void} [options.onModelBytes] - The model's progress
 * @param {function(number): void} [options.onCompanionBytes] - Its companions'
 * @param {Response} [options.response] - The model's own download, already asked for
 * @return {Promise<object>} The model as a File, its dependencies, and what it names that was
 *   not found
 */
async function loadWithDependencies(fileId, filename, extension, dirPath, { signal, response: asked, onModelBytes, onCompanionBytes = () => {} }) {
	logger.info('MultiFileHelpers', ' Loading model with dependencies:', {
		fileId,
		filename,
		extension,
		dirPath,
	})

	// Fetch main file
	// buildFileUrl resolves to the token-keyed public route on a share page.
	const response = asked ?? await fetch(buildFileUrl(fileId), { signal })

	if (!response.ok) {
		// Try to extract error message from response
		let errorMessage = `Failed to fetch model: ${response.status} ${response.statusText}`
		try {
			const errorData = await response.json()
			if (errorData?.error || errorData?.message) {
				errorMessage = errorData.error || errorData.message
			}
		} catch (e) {
			// Response is not JSON, use status text
		}

		logger.error('MultiFileHelpers', 'Failed to fetch main model file', {
			fileId,
			filename,
			status: response.status,
			statusText: response.statusText,
			errorMessage,
		})

		// A 404, 403 or 401 says what it means in the viewer's language
		throw downloadError(response.status, errorMessage)
	}

	const arrayBuffer = await readBody(response, { signal, onBytes: onModelBytes })

	// Determine MIME type based on extension
	const getMimeType = (ext) => {
		const mimeTypes = {
			obj: 'model/obj',
			gltf: 'model/gltf+json',
			glb: 'model/gltf-binary',
			mtl: 'model/mtl',
			stl: 'model/stl',
			ply: 'model/ply',
			fbx: 'model/x.fbx',
			'3mf': 'model/3mf',
			'3ds': 'model/3ds',
			dae: 'model/dae',
			x3d: 'model/x3d',
			wrl: 'model/vrml',
			vrml: 'model/vrml',
		}
		return mimeTypes[ext] || 'application/octet-stream'
	}

	const blob = new Blob([arrayBuffer], { type: getMimeType(extension) })
	// Use basename only — avoids leading-slash / full-path issues in ZIP exports.
	// A public share can hand us the DAV root as the filename, whose basename is empty;
	// falling back to the raw '/' would leave callers with nothing to dispatch on.
	const mainBasename = filename.split('/').pop() || `model.${extension}`
	const mainFile = new File([blob], mainBasename, { type: getMimeType(extension) })

	logger.info('MultiFileHelpers', ' Created main file:', {
		name: mainFile.name,
		size: mainFile.size,
		type: mainFile.type,
		lastModified: mainFile.lastModified,
	})

	// Fetch dependencies based on format
	let dependencyResult = { found: [], missing: [] }
	// Whether it names any, found or not
	let namesCompanions = false
	let companionBytes = 0
	const load = {
		signal,
		onReceived: (more) => {
			companionBytes += more
			onCompanionBytes(companionBytes)
		},
	}
	throwIfAborted(signal)
	onCompanionBytes(0)

	if (extension === 'obj') {
		const objText = await mainFile.text()
		dependencyResult = await fetchObjDependencies(objText, filename, fileId, dirPath, load)
	} else if (extension === 'gltf') {
		const gltfText = await mainFile.text()
		dependencyResult = await fetchGltfDependencies(gltfText, filename, fileId, dirPath, load)
	} else if (extension === 'fbx' || extension === '3ds') {
		// Both name their textures in binary structures. Parsed, they resolve by
		// declaration like every other format — the only route open on a public share,
		// where the folder listing needs a session.
		dependencyResult = await fetchBinaryDependencies(arrayBuffer, extension, fileId, dirPath, load)
		throwIfAborted(signal)

		// A document whose declarations resolved to nothing still finds its textures by
		// listing the folder when signed in. Keeping that means models the parsers do not
		// cover — an exporter writing only an absolute FileName, say — are no worse off
		// than before; on a share page there is nothing to fall back to. A model with
		// embedded textures was understood, so it does not go downloading the folder's
		// images for textures it already holds.
		// Only for a model that names an image: one the parser read but the lookup did not
		// find, or, where the parser read nothing, one the model's bytes name. A model that
		// names none has no texture for the folder's images to be.
		const namesOne = dependencyResult.missing.length > 0 || namesAnImage(arrayBuffer)
		namesCompanions = dependencyResult.missing.length > 0
		if (dependencyResult.found.length === 0 && dependencyResult.embedded.length === 0 && !isPublicShare() && namesOne) {
			dependencyResult = await fetchFbxDependencies(filename, fileId, dirPath, load)
		}
	} else if (isUsdStage(extension)) {
		dependencyResult = await fetchUsdDependencies(arrayBuffer, mainBasename, fileId, dirPath, load)
	} else if (extension === 'scad') {
		const [{ fetchScadDependencies }, { scadPathsIn }] = await Promise.all([
			import('../openscad/fetchCompanions.js'),
			import('../openscad/scadCompanions.js'),
		])
		const design = await mainFile.text()
		// What is not there is never called missing for a design
		namesCompanions = scadPathsIn(design).length > 0
		dependencyResult = await fetchScadDependencies(design, dirPath, load)
	} else if (extension === 'dae' || extension === 'x3d') {
		// COLLADA and X3D name their textures, so they resolve by declaration — the
		// only route open on a public share, where the folder listing needs a session.
		const xmlText = await mainFile.text()
		dependencyResult = await fetchXmlDependencies(xmlText, extension, fileId, dirPath, load)
		namesCompanions = dependencyResult.missing.length > 0

		// Signed in, a document whose declarations resolved to nothing still used to
		// find its textures by listing the folder. Keep that as a fallback so this is
		// not a regression for files the patterns do not cover; on a share page the
		// listing is unavailable and there is nothing to fall back to.
		// Only for a document that names an image file: one that names none has no texture
		// for the folder's images to be.
		if (dependencyResult.found.length === 0 && !isPublicShare() && (dependencyResult.missing.length > 0 || namesAnImage(xmlText))) {
			dependencyResult = await fetchFbxDependencies(filename, fileId, dirPath, load)
		}
	}
	// GLB, STL, PLY, etc. are single-file formats - no dependencies

	// Cancelled meanwhile, what was cut short reads as missing: it is no model to open
	throwIfAborted(signal)

	const dependencies = dependencyResult.found || []
	const missingFiles = dependencyResult.missing || []
	// Named, but not looked for: the model names more files than the viewer fetches for one
	const skippedFiles = dependencyResult.skipped || []
	// What is kept of the model for others may not take in files they cannot see
	// (thumbnails/captureFromViewer.js)
	mainFile._namesCompanions = namesCompanions || dependencies.length + missingFiles.length + skippedFiles.length > 0

	logger.info('MultiFileHelpers', ' Loaded dependencies:', dependencies.length)
	if (missingFiles.length > 0) {
		logger.warn('MultiFileHelpers', ' Missing files:', missingFiles)
	}

	const result = {
		mainFile,
		dependencies,
		missingFiles,
		skippedFiles,
		allFiles: [mainFile, ...dependencies],
	}

	logger.info('MultiFileHelpers', ' Returning result:', {
		mainFile: { name: result.mainFile.name, size: result.mainFile.size, type: result.mainFile.type },
		dependencies: result.dependencies.map(f => ({ name: f.name, size: f.size, type: f.type })),
		missingFiles: result.missingFiles,
		allFilesCount: result.allFiles.length,
	})

	return result
}
