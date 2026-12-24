/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Background thumbnail worker: loads one model and renders it to a PNG on an
 * OffscreenCanvas, off the page's thread. Started per job by workerRenderer.js, which
 * terminates it when the job is over, so nothing here needs to clean up after itself.
 *
 * In:  { extension, buffer, additionalFiles, filePaths?, appWebRoot, name?, measure?, statsOnly? },
 *      with `buffer` transferred; `filePaths` is each companion's `_relativePath` and
 *      `_usdKeys`, which a file copied into the worker loses. `measure` also measures the model (stats/extractStats.js) from the
 *      file `name`; `statsOnly` measures it and draws nothing, which needs no WebGL
 * Out: { ok: true, blob, stats? } (no blob for `statsOnly`; `stats` is null when the model
 *      could not be measured) or { ok: false, error, stage, empty?, refused?, tooLarge?,
 *      unreadable?, missingFiles? }, where `stage` is 'load' when the loader could not read the model and
 *      'render' when drawing it failed; `tooLarge` when its XML was longer than the parser
 *      takes or the browser ran out of room for it; `unreadable` when its loader found it
 *      damaged or of a kind it does not read; `missingFiles` names the files it lacks
 *
 * The job loads nothing but the files it was handed, its own data: and blob: URLs and the
 * app's decoder assets (see workerResources.js). A model that names anything else fails
 * at the 'load' stage, without a request being made for it.
 *
 * In:  { probe: true }, the capability check from probeWorkerRendering()
 * Out: { probe: true, ok, error? }
 *
 * In:  { open: 'ifc', appWebRoot }, from the viewer (cad/readCad.js), which has an IFC file
 *      read here for its shapes: this script has web-ifc, too large to ship once more. The
 *      messages that follow are answerJobs.js's, and no thumbnail is made
 */

import * as THREE from 'three'
import { answerJobs } from '../cad/answerJobs.js'
import { openIfc } from '../cad/ifcReader.js'
import { setAppWebRoot } from '../loaders/appAssetPath.js'
import { loadModelByExtension } from '../loaders/registry.js'
import { extractModelStats } from '../stats/extractStats.js'
import { ERROR_TYPES } from '../utils/error-handler.js'
import { describeError } from './errors.js'
import { EmptyModelError, renderThumbnail } from './renderThumbnail.js'
import { createWorkerResources, guardWorkerRequests, RefusedResourceError } from './workerResources.js'

const SIZE = 512

/**
 * Formats whose loader parses XML with `new DOMParser()`, which a worker does not have.
 * The parser is loaded for these only, so no other job downloads it. A format missing
 * here fails in tests/playwright/thumbnail-worker.spec.ts with "DOMParser is not defined".
 */
const XML_FORMATS = new Set(['3mf', 'amf', 'dae', 'x3d', 'fcstd'])

// The running job's resources. Until a job names its files and the app root, nothing
// but data: URLs may be loaded.
let resources = createWorkerResources({ baseUrl: self.location.href })

// Every fetch, XMLHttpRequest and object URL of this worker goes through `resources`,
// whichever loader or decoder makes it
guardWorkerRequests(self, () => resources)

// Loaders that set up no loading manager of their own use the default one, and the glTF
// and 3DS loaders hand it every URL they could not map to a file themselves
THREE.DefaultLoadingManager.setURLModifier((url) => resources.resolve(url))

// A document the XML parser refused for its size, during the running job. Loaders may
// wrap the error in their own, so the parser reports it here as well.
let xmlTooLarge = null

// Image decodes still running. Loaders hand back their model before its textures have
// arrived, which the viewer's render loop never notices; a single render would.
const pendingImages = new Set()

/*
 * three's ImageLoader decodes through an <img>, which a worker does not have, so every
 * loader that goes through TextureLoader (FBX, 3DS, 3DM, VRML, native MTL) would fail on
 * the first texture it meets. Decode with fetch and createImageBitmap instead. WebGL
 * ignores flipY for a bitmap, so flip while decoding, as the upload of an <img> does.
 * This worker only ever runs one render, so patching the prototype touches nothing else.
 */
THREE.ImageLoader.prototype.load = function(url, onLoad, onProgress, onError) {
	const resolved = this.manager.resolveURL(this.path === undefined ? url : this.path + url)
	this.manager.itemStart(resolved)
	// A loader's own manager may hand back a URL as the model wrote it: map it to a
	// handed file, or refuse it here rather than leave that to the fetch guard
	const target = resources.resolve(resolved)
	const request = resources.isAllowed(target)
		? fetch(target)
		: Promise.reject(new RefusedResourceError(target))
	const decoding = request
		.then((response) => {
			if (!response.ok) {
				throw new Error(`HTTP ${response.status} for ${resolved}`)
			}
			return response.blob()
		})
		.then(blob => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none' }))
		.then((bitmap) => {
			onLoad?.(bitmap)
			this.manager.itemEnd(resolved)
		})
		.catch((error) => {
			onError?.(error)
			this.manager.itemError(resolved)
			this.manager.itemEnd(resolved)
		})
	pendingImages.add(decoding)
	decoding.finally(() => pendingImages.delete(decoding))
	return null
}

/**
 * Wait until no image is left decoding, including any a finished one started.
 */
async function imagesDecoded() {
	while (pendingImages.size > 0) {
		await Promise.allSettled([...pendingImages])
	}
}

/**
 * Answer the capability probe: the renderer needs WebGL 2 on an OffscreenCanvas.
 */
function answerProbe() {
	try {
		const context = new OffscreenCanvas(1, 1).getContext('webgl2')
		self.postMessage(context
			? { probe: true, ok: true }
			: { probe: true, ok: false, error: 'No WebGL 2 context on an OffscreenCanvas' })
	} catch (error) {
		self.postMessage({ probe: true, ok: false, error: describeError(error) })
	}
}

/**
 * Which stage to report a failure under. A loader chunk or decoder that could not be
 * fetched (a network error, or a page left open across an app upgrade whose chunks are
 * gone) is the environment's fault, not the model's, even though it fails while loading.
 *
 * @param {'load'|'render'} stage - Where the job was
 * @param {unknown} error - What it failed with
 * @return {'load'|'render'|'environment'} The stage to report
 */
function failedStage(stage, error) {
	if (resources.refused.length > 0) {
		// Whatever the loader made of the refusal, it is the model's doing
		return 'load'
	}
	const text = describeError(error)
	if (stage === 'load' && /dynamically imported module|Importing a module script failed|Failed to fetch|NetworkError/i.test(text)) {
		return 'environment'
	}
	return stage
}

self.onmessage = async ({ data }) => {
	if (data?.probe) {
		answerProbe()
		return
	}
	if (data?.open) {
		resources = createWorkerResources({ appWebRoot: data.appWebRoot, baseUrl: self.location.href })
		self.onmessage = answerJobs(self, { ifc: openIfc })
		await self.onmessage({ data })
		return
	}
	const { extension, buffer, additionalFiles = [], filePaths = [], appWebRoot, name, measure = false, statsOnly = false } = data
	additionalFiles.forEach((file, i) => {
		const { relativePath, usdKeys } = filePaths[i] ?? {}
		if (relativePath) {
			file._relativePath = relativePath
		}
		if (usdKeys) {
			file._usdKeys = usdKeys
		}
	})
	let stage = 'load'
	try {
		if (appWebRoot) {
			setAppWebRoot(appWebRoot)
		}
		resources = createWorkerResources({ files: additionalFiles, appWebRoot, baseUrl: self.location.href })
		if (XML_FORMATS.has(String(extension).toLowerCase())) {
			const { installWorkerDomParser } = await import('./workerDomParser.js')
			installWorkerDomParser(self, { onTooLarge: (error) => { xmlTooLarge = error } })
		}

		// No scene: the loader hands the model back without adding it anywhere. No
		// renderer either, so KTX2 textures are unpacked whole.
		const result = await loadModelByExtension(extension, buffer, {
			THREE,
			additionalFiles,
			fileExtension: extension,
			fileName: name,
			// A scan is drawn at the thumbnail budget (pointclouds/limits.js), in this thread
			thumbnail: true,
			hasDraco: true,
			hasKtx2: true,
		})
		if (!result?.object3D) {
			throw new Error('No valid 3D object returned from loader')
		}
		await imagesDecoded()
		// A loader may carry on without a document it could not parse (FreeCAD's
		// GuiDocument.xml, say); the thumbnail must not
		if (xmlTooLarge) {
			throw xmlTooLarge
		}
		// A loader may carry on without a texture it could not load; the thumbnail must not
		if (resources.refused.length > 0) {
			throw new RefusedResourceError(resources.refused[0])
		}

		// Measured before it is drawn, from the model as loaded; a model that cannot be
		// measured still gets its thumbnail
		const stats = measure || statsOnly
			? extractModelStats(result.object3D, { filename: name || `model.${extension}` })
			: undefined
		if (statsOnly) {
			self.postMessage({ ok: true, stats })
			return
		}

		stage = 'render'
		const blob = await renderThumbnail(result.object3D, {
			canvas: new OffscreenCanvas(SIZE, SIZE),
			size: SIZE,
		})
		self.postMessage({ ok: true, blob, stats })
	} catch (error) {
		// Name the refusal rather than what the loader made of it
		const reason = resources.refused.length > 0
			? new RefusedResourceError(resources.refused[0])
			: (xmlTooLarge ?? error)
		const message = { ok: false, error: describeError(reason), stage: failedStage(stage, error) }
		// The type a loader gave its error says whose fault it is, unless it only wrapped a
		// decoder that could not be fetched
		const type = message.stage === 'load' ? error?.type : undefined
		if (resources.refused.length > 0) {
			// Told apart from a load that failed on its own, which the host counts
			message.refused = true
		} else if (xmlTooLarge || type === ERROR_TYPES.MEMORY) {
			// The file's size, which the host skips without counting it against the browser
			message.tooLarge = true
		} else if (error instanceof EmptyModelError || type === ERROR_TYPES.EMPTY) {
			message.empty = true
		} else if (type === ERROR_TYPES.PARSING || type === ERROR_TYPES.FORMAT) {
			message.unreadable = true
		} else if (error?.missingFiles?.length > 0) {
			message.missingFiles = error.missingFiles
		}
		self.postMessage(message)
	}
}
