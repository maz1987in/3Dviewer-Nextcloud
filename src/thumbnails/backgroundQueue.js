/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Works through the models of the folder the user is browsing, one at a time, making the
 * thumbnails that are missing. Each file is downloaded only within the user's size, time
 * and per-visit budget limits, rendered in a disposable worker and uploaded under the
 * version its status described.
 *
 * Every dependency is injected, so this module holds only the scheduling rules and runs
 * without a DOM. Nothing a dependency throws escapes it.
 *
 * A file is marked skipped only for what would happen again on the next visit: running
 * out of time, a model with nothing to draw, a download the server refuses (4xx), a
 * model the loader cannot parse, a model that names a URL outside the files it was handed
 * (refused by the worker), or a model that with its companions needs more than a whole
 * folder budget. A companion the model declares that cannot be found skips it for a while
 * only: the folder may be one that files are still being uploaded to. For an OpenSCAD
 * design it is the worker that finds this out.
 * Failures of the browser or the network (no WebGL in a worker, a worker that will not
 * start or crashes, a network error or a 5xx) never skip a file. A one-time capability
 * probe before the first download, and a breaker after BREAKER_LIMIT failures of that
 * kind in a row, stop background work for the page instead. A refusal is not of that kind
 * and does not count, nor is a file its loader says is damaged: the file is skipped and the
 * streak is left as it was. A load that failed without saying why does count.
 *
 * The server draws many formats itself when the Files app asks for a row's preview, at the
 * same time as this works through the folder. So the files only a browser can draw go
 * first, and a status that is not fresh is asked for again before a download is spent on it.
 *
 * A thumbnail is written once per version and never replaced, so none is made from a
 * load that is missing a declared companion: one left out for the budget ends the visit
 * and is tried again with the next visit's fresh budget; one that is not there skips the
 * file, and the viewer, which searches more widely, makes its first thumbnail.
 */

import { logger } from '../utils/logger.js'
import { pushAll } from '../utils/arrayHelpers.js'
import {
	EmptyModelError,
	ThumbnailBudgetError,
	ThumbnailEnvironmentError,
	ThumbnailIncompleteError,
	ThumbnailRefusedError,
	ThumbnailTimeoutError,
	ThumbnailTooLargeError,
	ThumbnailUnreadableError,
} from './errors.js'
// From formats.js rather than workerRenderer.js, which would pull in the worker factory
import { canRenderInBackground, mayFetchCompanion } from './formats.js'

const BYTES_PER_MB = 1048576
// Consecutive failures that are neither a timeout, a model too large to parse, an empty or
// unreadable model nor a refusal, after which the browser is assumed unable to make
// thumbnails and the page stops trying
const BREAKER_LIMIT = 3
// How long a status is trusted. The server draws a folder's models at the rate of about one
// a second, so an older one may offer a file that has its picture by now
const STATUS_MAX_AGE_MS = 2000
// And that of a file the server does not draw, for which another browser would have had to
const BROWSER_STATUS_MAX_AGE_MS = 60000
// How many files are asked about again at once: those next in line, since the answer for one
// far down would be old again by its turn
const RECHECK_BATCH = 20
// How often in one visit a model is tried again because a file it lacked arrived. Each try
// downloads the model, and it may lack several
const MAX_COMPANION_RETRIES = 3

/** @typedef {import('./thumbnailApi.js').ThumbnailStatus} ThumbnailStatus */

/**
 * @typedef {object} BackgroundQueueDeps
 * @property {import('./thumbnailSettings.js').ThumbnailSettings} settings - Limits to work within
 * @property {object} api - Server calls
 * @property {(fileIds: number[]) => Promise<Map<number, ThumbnailStatus>>} api.fetchStatus - See thumbnailApi.js
 * @property {(fileId: number, etag: string, blob: Blob) => Promise<string>} api.uploadThumbnail - See thumbnailApi.js
 * @property {(fileId: number, etag: string, stats: object) => Promise<string>} [api.uploadModelStats] - See
 *   stats/statsApi.js; without it the models are not measured
 * @property {(fileId: number, filename: string, extension: string, dirPath: string, options: LoadOptions) => Promise<LoadResult>} load
 *   - Downloads a model and its companion files; see backgroundLoad.js
 * @property {(job: object, options: {timeoutMs: number, signal: AbortSignal}) => Promise<Blob>} render
 *   - Renders in a worker; see workerRenderer.js
 * @property {(options: {timeoutMs: number}) => Promise<boolean>} [probe] - Whether this
 *   browser can render in a worker at all; asked once, before the first download. Without
 *   it the browser is assumed able
 * @property {object} skips - The per-browser skip list
 * @property {(fileId: number, etag: string) => boolean} skips.isSkipped - See skipList.js
 * @property {(fileId: number, etag: string, options?: {temporary?: boolean}) => void} skips.markSkipped - See skipList.js
 * @property {(fileId: number, etag: string) => void} [skips.unmarkSkipped] - See skipList.js
 * @property {object} env - The page around the queue
 * @property {() => boolean} env.isPaused - True while work should wait (e.g. hidden tab)
 * @property {(cb: () => void) => void} env.onResume - Calls `cb` once work may go on
 * @property {() => Promise<void>} env.whenIdle - Resolves at a moment the page is idle
 * @property {() => number} [env.now] - Current time in ms; defaults to Date.now
 * @property {(cb: () => void, ms: number) => (() => void)} [env.setTimer] - Calls `cb` after
 *   `ms` and returns a cancel function; defaults to setTimeout
 * @property {(fileId: number, blob: Blob, etag: string) => void} [onThumbnail] - Told about each
 *   stored thumbnail and the version it is of
 */

/**
 * What `load` is given besides the file.
 *
 * @typedef {object} LoadOptions
 * @property {AbortSignal} signal - Fires at the file's time limit or when the visit ends;
 *   every request of the load must stop then
 * @property {number} budgetBytes - What is left of the folder budget; the load must not
 *   download more, main file and companions together
 * @property {(bytes: number) => void} onBytes - To be told about each chunk received, so
 *   a load stopped midway still counts what it downloaded
 */

/**
 * What `load` resolves with. Only `mainFile` is required; a load that leaves the rest
 * out had every companion the model declares.
 *
 * @typedef {object} LoadResult
 * @property {File} mainFile - The model
 * @property {File[]} [dependencies] - Its companions
 * @property {string[]} [missingFiles] - Declared companions that were not fetched
 * @property {boolean} [budgetReached] - One of them was left out for the budget
 * @property {number} [bytesNeeded] - With `budgetReached`, the fewest bytes the load
 *   needs, which a fresh visit's budget may or may not cover
 */

/**
 * @param {() => void} cb - What to call
 * @param {number} ms - After how long
 * @return {() => void} Cancels the call
 */
function defaultSetTimer(cb, ms) {
	const timer = setTimeout(cb, ms)
	return () => clearTimeout(timer)
}

/**
 * @param {string} name - File name
 * @return {string} Extension after the last dot, lower case; empty when there is none
 */
function extensionOf(name) {
	const dot = String(name ?? '').lastIndexOf('.')
	return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * @param {string} path - A file's name, or a path to it as a model writes one
 * @return {string} The name alone, lower case
 */
function nameKey(path) {
	return String(path).split(/[/\\]/).pop().toLowerCase()
}

/**
 * Wait for a promise, but give up as soon as the signal fires.
 *
 * @template T
 * @param {Promise<T>} promise - What to wait for
 * @param {AbortSignal} signal - Ends the wait early
 * @return {Promise<T|undefined>} The promise's value, or undefined once aborted
 */
function untilAborted(promise, signal) {
	if (signal.aborted) {
		return Promise.resolve()
	}
	return new Promise((resolve, reject) => {
		const onAbort = () => resolve()
		signal.addEventListener('abort', onAbort, { once: true })
		Promise.resolve(promise).then(
			(value) => {
				signal.removeEventListener('abort', onAbort)
				resolve(value)
			},
			(error) => {
				signal.removeEventListener('abort', onAbort)
				reject(error)
			},
		)
	})
}

/**
 * @param {BackgroundQueueDeps} deps - Everything the queue talks to
 * @return {{setFolder: (folderKey: string, fileIds: number[], visibleIds?: Set<number>) => void, filesChanged: (versions: Map<number, string>, names?: Set<string>) => void, stop: () => void, idle: () => Promise<void>}}
 *   The queue
 */
export function createBackgroundQueue(deps) {
	const { settings, api, load, render, skips, env } = deps
	const now = () => (env.now ? env.now() : Date.now())
	const setTimer = env.setTimer ?? defaultSetTimer

	/**
	 * One visit to a folder.
	 *
	 * @typedef {object} Visit
	 * @property {string} key - The folder
	 * @property {AbortController} controller - Fires when the visit ends
	 * @property {Set<number>} known - Every id given for this visit
	 * @property {number[]} unfetched - Ids whose status has not been asked for yet
	 * @property {number[]} pending - Ids waiting to be processed, in order
	 * @property {Map<number, ThumbnailStatus>} statuses - Status by id, as last fetched
	 * @property {Map<number, number>} askedAt - When each status was asked for
	 * @property {Map<number, {etag: string, lacks: Set<string>, tries: number}>} incomplete - Models
	 *   that lacked companions: the version, the names of those still not there, and how often
	 *   they have been looked for
	 * @property {Set<string>} arrived - Names of the files that arrived since the model being
	 *   processed was taken up
	 * @property {number} budget - Bytes this visit may still download
	 * @property {boolean} ended - No more work will be done for this visit
	 * @property {boolean} running - A loop is working on this visit
	 */

	/** @type {?Visit} */
	let visit = null
	// Settles when the most recent loop has let go, so loops never overlap: a new folder
	// waits for the old one's job to wind down after its abort instead of starting a second
	let tail = Promise.resolve()
	// Set once this browser is found unable to make thumbnails; nothing runs on this page after
	let halted = false
	/** @type {?Promise<boolean>} The capability probe, asked once per page */
	let capability = null
	// Failures in a row that point at the browser rather than the file
	let failureStreak = 0

	/**
	 * Stop all background work on this page, skipping nothing.
	 *
	 * @param {string} reason - For the log
	 */
	const halt = (reason) => {
		if (halted) {
			return
		}
		halted = true
		logger.warn('backgroundQueue', 'Background thumbnails stopped for this page', { reason })
		visit?.controller.abort()
		visit = null
	}

	/** Count a failure that may be the browser's, and trip the breaker at the limit. */
	const noteFailure = () => {
		failureStreak += 1
		if (failureStreak >= BREAKER_LIMIT) {
			halt(`${failureStreak} renders in a row failed`)
		}
	}

	/**
	 * Whether the browser can render in a worker, probing it the first time.
	 *
	 * @param {Visit} v - The visit asking, whose end stops the wait (not the probe)
	 * @return {Promise<boolean|undefined>} The answer, or undefined if the visit ended first
	 */
	const isCapable = (v) => {
		if (!deps.probe) {
			return Promise.resolve(true)
		}
		capability ??= Promise.resolve()
			.then(() => deps.probe({ timeoutMs: settings.timeoutSeconds * 1000 }))
			.then((ok) => ok === true, () => false)
		return untilAborted(capability, v.controller.signal)
	}

	/**
	 * @param {Visit} v - A visit
	 * @return {boolean} False once the user has left it or it was stopped
	 */
	const isCurrent = (v) => visit === v && !v.controller.signal.aborted

	/**
	 * @param {Visit} v - The visit to add to
	 * @param {number[]} fileIds - Ids in the order the folder lists them
	 * @param {Set<number>} visibleIds - Ids on screen, which go first
	 */
	const enqueue = (v, fileIds, visibleIds) => {
		const fresh = fileIds.filter((id) => !v.known.has(id) && v.known.add(id))
		const ordered = [
			...fresh.filter((id) => visibleIds.has(id)),
			...fresh.filter((id) => !visibleIds.has(id)),
		]
		// One at a time: a folder can hold more files than a call takes arguments
		pushAll(v.unfetched, ordered)
		pushAll(v.pending, ordered)
	}

	/**
	 * Ask for the status of some files and keep the answers. A file the answer leaves out is
	 * gone, and so is what was known of it.
	 *
	 * @param {Visit} v - The visit
	 * @param {number[]} ids - File ids
	 */
	async function updateStatuses(v, ids) {
		const askedAt = now()
		const statuses = await untilAborted(api.fetchStatus(ids), v.controller.signal)
		if (!isCurrent(v)) {
			return
		}
		for (const id of ids) {
			const status = statuses?.get(id)
			if (status) {
				v.statuses.set(id, status)
				v.askedAt.set(id, askedAt)
			} else {
				v.statuses.delete(id)
			}
		}
	}

	/**
	 * Take the next file from the visit's list: first those only a browser can draw, so the
	 * budget is not spent on models the server is drawing.
	 *
	 * @param {Visit} v - The visit, with a file pending
	 * @return {number} Its id
	 */
	const takeNext = (v) => {
		const index = v.pending.findIndex((id) => !v.statuses.get(id)?.serverDraws)
		return v.pending.splice(Math.max(index, 0), 1)[0]
	}

	/**
	 * Whether a file is one to make a thumbnail for, whatever is left of the budget.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - File id
	 * @return {boolean} False when it has one, was skipped before, or can't be done here
	 */
	const needsThumbnail = (v, id) => {
		const status = v.statuses.get(id)
		return Boolean(status)
			&& canRenderInBackground(extensionOf(status.name))
			&& status.canEdit
			&& !status.hasThumbnail
			&& !skips.isSkipped(id, status.etag)
			&& status.size <= settings.maxFileSizeMB * BYTES_PER_MB
	}

	/**
	 * Before a file is downloaded, make sure its status is fresh: the server may have drawn
	 * it since. The next files in line are asked about with it. When the server can't answer
	 * now, the status it gave before stands: the upload is checked against the file's
	 * version, and is not taken for a file that has its picture.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - The file about to be processed
	 */
	async function recheck(v, id) {
		const isOld = (each) => now() - v.askedAt.get(each)
			> (v.statuses.get(each)?.serverDraws ? STATUS_MAX_AGE_MS : BROWSER_STATUS_MAX_AGE_MS)
		if (!isOld(id)) {
			return
		}
		const ids = [id]
		for (const next of v.pending) {
			if (ids.length === RECHECK_BATCH) {
				break
			}
			// Those the server may draw wait until the others are done (takeNext)
			const inLine = v.statuses.get(next)?.serverDraws === v.statuses.get(id)?.serverDraws
			if (inLine && isOld(next) && needsThumbnail(v, next)) {
				ids.push(next)
			}
		}
		try {
			await updateStatuses(v, ids)
		} catch (error) {
			logger.info('backgroundQueue', 'Could not ask for the status again', { error })
		}
	}

	/**
	 * Skip a model that lacks companions it names, for a while: they may still be uploading,
	 * and `filesChanged` has it tried again once they are there. If they have arrived since it
	 * was taken up, it goes back in line instead. One that names a file that may not show in
	 * its thumbnail is skipped for good: no upload brings that one within reach.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - File id
	 * @param {ThumbnailStatus} status - Its status, from before the download
	 * @param {string[]} missing - The companions that were looked for and not found
	 */
	const setAside = (v, id, { etag, companions = 'none' }, missing) => {
		if (!missing.every((ref) => mayFetchCompanion(companions, ref))) {
			skips.markSkipped(id, etag)
			return
		}
		const tries = (v.incomplete.get(id)?.tries ?? 0) + 1
		const lacks = new Set(missing.map(nameKey).filter((name) => !v.arrived.has(name)))
		v.incomplete.set(id, { etag, lacks, tries })
		if (lacks.size === 0 && tries <= MAX_COMPANION_RETRIES) {
			// A model replaced meanwhile is in line already, or about to be
			if (v.statuses.get(id)?.etag === etag) {
				v.pending.push(id)
			}
		} else {
			skips.markSkipped(id, etag, { temporary: true })
		}
	}

	/**
	 * Decide, before anything is downloaded, whether a file gets a thumbnail now. A file
	 * that does not fit what is left of the budget ends the visit: nothing more is
	 * downloaded, and the file is not skipped. One larger than a whole folder budget can
	 * never fit, so it is skipped instead and the visit goes on with the next file.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - File id
	 * @return {?ThumbnailStatus} The file's status when it should be processed, else null
	 */
	function eligibleStatus(v, id) {
		if (!needsThumbnail(v, id)) {
			return null
		}
		const status = v.statuses.get(id)
		if (status.size > settings.folderBudgetMB * BYTES_PER_MB) {
			// No visit's budget can hold it; ending the visit would stop every visit here
			logger.info('backgroundQueue', 'Model is larger than a whole folder budget', { fileId: id, size: status.size })
			skips.markSkipped(id, status.etag)
			return null
		}
		if (status.size > v.budget) {
			v.ended = true
			return null
		}
		return status
	}

	/**
	 * Download, render and upload the thumbnail for one eligible file of the visit.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - File id
	 * @param {ThumbnailStatus} status - Its status, fetched before the download
	 */
	async function processFile(v, id, status) {
		const extension = extensionOf(status.name)
		v.arrived.clear()
		const timeoutMs = settings.timeoutSeconds * 1000
		const deadline = now() + timeoutMs
		const files = await download(v, id, status, extension, timeoutMs)
		if (!files) {
			return
		}
		const { mainFile, dependencies } = files

		const remaining = deadline - now()
		if (remaining <= 0) {
			logger.info('backgroundQueue', 'Download used up the time limit', { fileId: id })
			skips.markSkipped(id, status.etag)
			return
		}

		let blob
		// The model is loaded for the thumbnail anyway, so it is measured while it is: what the
		// Files sidebar's "3D" tab shows (stats/extractStats.js), unless this version has it
		let stats = null
		try {
			blob = await render(
				{
					extension,
					buffer: await mainFile.arrayBuffer(),
					additionalFiles: dependencies,
					name: status.name,
					measure: !status.hasStats,
					onStats: (measured) => { stats = measured },
				},
				{ timeoutMs: remaining, signal: v.controller.signal },
			)
		} catch (error) {
			if (!isCurrent(v)) {
				// Aborted because the user left; not the file's fault
				return
			}
			if (error instanceof ThumbnailIncompleteError) {
				logger.info('backgroundQueue', 'The model names files that are not there', { fileId: id, missingFiles: error.missingFiles })
				setAside(v, id, status, error.missingFiles)
				return
			}
			if (error instanceof ThumbnailTimeoutError) {
				logger.info('backgroundQueue', 'Render ran out of time', { fileId: id })
			} else if (error instanceof ThumbnailTooLargeError) {
				// Like a timeout: a limit of this work, not a fault of the browser
				logger.info('backgroundQueue', 'Model too large to parse in the background', { fileId: id })
			} else if (error instanceof EmptyModelError) {
				// The worker ran fine; the model just has nothing to draw
				failureStreak = 0
				logger.info('backgroundQueue', 'Model has no geometry to render', { fileId: id })
			} else if (error instanceof ThumbnailRefusedError) {
				// The model's doing, and the same next visit; not the browser's, so it does
				// not count toward the breaker. Otherwise three crafted models in a folder
				// would stop background work for everyone who browses it
				logger.info('backgroundQueue', 'The worker refused a file the model named', { fileId: id, error })
			} else if (error instanceof ThumbnailUnreadableError) {
				// The file's too: a folder of cut-off uploads or Git LFS pointers must not
				// stop the page either
				logger.info('backgroundQueue', 'The model could not be read', { fileId: id, error })
			} else if (error instanceof ThumbnailEnvironmentError) {
				// The worker, not the file: try again next visit
				logger.warn('backgroundQueue', 'The thumbnail worker failed', { fileId: id, error })
				noteFailure()
				return
			} else {
				logger.warn('backgroundQueue', 'Render failed', { fileId: id, error })
				noteFailure()
			}
			// It would fail the same way next visit; "Retry skipped files" clears this
			skips.markSkipped(id, status.etag)
			return
		}
		failureStreak = 0
		if (!isCurrent(v)) {
			return
		}

		// The etag from before the download: if the file changed since, the server
		// answers 'stale' and the next visit renders the new version
		const outcome = await api.uploadThumbnail(id, status.etag, blob)
		if (outcome === 'stored') {
			deps.onThumbnail?.(id, blob, status.etag)
		} else if (outcome !== 'exists') {
			logger.info('backgroundQueue', 'Thumbnail not stored', { fileId: id, outcome })
		}
		if (stats && api.uploadModelStats && isCurrent(v)) {
			await storeStats(id, status.etag, stats)
		}
	}

	/**
	 * Store what was measured of a version. Never throws: the thumbnail is made, and the tab
	 * measures the model itself when it opens without numbers.
	 *
	 * @param {number} id - File id
	 * @param {string} etag - The version, from before the download
	 * @param {object} stats - What the worker measured
	 */
	async function storeStats(id, etag, stats) {
		try {
			const outcome = await api.uploadModelStats(id, etag, stats)
			if (outcome !== 'stored' && outcome !== 'exists') {
				logger.info('backgroundQueue', 'Statistics not stored', { fileId: id, outcome })
			}
		} catch (error) {
			logger.info('backgroundQueue', 'Statistics not stored', { fileId: id, error })
		}
	}

	/**
	 * Download a file and its companions under one signal that fires at the file's time
	 * limit or when the visit ends, so no request outlives either. Every byte received
	 * counts against the visit's budget, even when the download was stopped midway.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - File id
	 * @param {ThumbnailStatus} status - Its status
	 * @param {string} extension - Its extension
	 * @param {number} timeoutMs - The file's time limit, which the download starts
	 * @return {Promise<?{mainFile: File, dependencies: File[]}>} The files, or null when
	 *   there is nothing to render
	 */
	async function download(v, id, status, extension, timeoutMs) {
		const job = new AbortController()
		let timedOut = false
		const leave = () => job.abort()
		v.controller.signal.addEventListener('abort', leave, { once: true })
		const cancelTimer = setTimer(() => {
			timedOut = true
			job.abort()
		}, timeoutMs)
		let received = 0

		try {
			const {
				mainFile,
				dependencies = [],
				missingFiles = [],
				budgetReached = false,
				bytesNeeded = 0,
			} = await load(id, status.name, extension, status.dir, {
				signal: job.signal,
				budgetBytes: v.budget,
				companions: status.companions ?? 'none',
				onBytes: (bytes) => {
					received += bytes
				},
			})
			if (!isCurrent(v)) {
				// Left the folder while downloading; the file is tried on the next visit
				return null
			}
			// Charged what it received: a file two paths found is downloaded once but returned
			// for each. A load that reports no progress is charged what it returned.
			v.budget -= received > 0 ? received : dependencies.reduce((sum, file) => sum + file.size, mainFile.size)

			// Never render without a declared companion: the thumbnail would be permanent
			if (budgetReached) {
				if (bytesNeeded > settings.folderBudgetMB * BYTES_PER_MB) {
					// No visit's budget can hold it; skip rather than download it every visit
					logger.info('backgroundQueue', 'Model needs more than a whole folder budget', { fileId: id, bytesNeeded })
					skips.markSkipped(id, status.etag)
				} else {
					// Not enough left this visit; the next one starts with a fresh budget
					logger.info('backgroundQueue', 'Folder budget spent on a companion', { fileId: id, missingFiles })
					v.ended = true
				}
				return null
			}
			if (missingFiles.length > 0) {
				// Still uploading, or gone; the viewer looks further for them and makes the
				// first thumbnail
				logger.info('backgroundQueue', 'Declared companions not found', { fileId: id, missingFiles })
				// The first is the one that was looked for; the rest were not, once it was missing
				setAside(v, id, status, missingFiles.slice(0, 1))
				return null
			}
			return { mainFile, dependencies }
		} catch (error) {
			if (!isCurrent(v)) {
				// Aborted because the user left; not the file's fault
				return null
			}
			v.budget -= received
			if (timedOut) {
				logger.info('backgroundQueue', 'Download used up the time limit', { fileId: id })
				skips.markSkipped(id, status.etag)
			} else if (error instanceof ThumbnailBudgetError) {
				// Bigger than its status said: stop the visit here, as for any file that does not fit
				v.ended = true
			} else if (error instanceof ThumbnailEnvironmentError) {
				logger.warn('backgroundQueue', 'Could not download the model', { fileId: id, error })
				noteFailure()
			} else {
				// Refused by the server (gone, forbidden, too large for it)
				logger.info('backgroundQueue', 'Could not download the model', { fileId: id, error })
				skips.markSkipped(id, status.etag)
			}
			return null
		} finally {
			cancelTimer()
			v.controller.signal.removeEventListener('abort', leave)
		}
	}

	/**
	 * Wait until the page is idle and not paused, or the visit ends.
	 *
	 * @param {Visit} v - The visit
	 */
	async function waitForTurn(v) {
		const { signal } = v.controller
		await untilAborted(env.whenIdle(), signal)
		while (!signal.aborted && env.isPaused()) {
			await untilAborted(new Promise((resolve) => env.onResume(resolve)), signal)
		}
	}

	/**
	 * Work through the visit's pending files until none are left or it ends.
	 *
	 * @param {Visit} v - The visit
	 * @return {Promise<void>} Never rejects
	 */
	async function runVisit(v) {
		try {
			while (isCurrent(v) && !v.ended && v.pending.length > 0) {
				if (v.unfetched.length > 0) {
					await updateStatuses(v, v.unfetched.splice(0))
					if (!isCurrent(v)) {
						break
					}
				}

				const id = takeNext(v)
				try {
					if (!needsThumbnail(v, id)) {
						continue
					}
				} catch (error) {
					logger.warn('backgroundQueue', 'Could not check the file', { fileId: id, error })
					continue
				}

				// A failed wait ends the visit rather than racing through the rest
				await waitForTurn(v)
				if (!isCurrent(v)) {
					break
				}
				const capable = await isCapable(v)
				if (!isCurrent(v)) {
					break
				}
				if (!capable) {
					halt('This browser cannot render thumbnails in a worker')
					break
				}
				await recheck(v, id)
				if (!isCurrent(v)) {
					break
				}

				try {
					const status = eligibleStatus(v, id)
					if (status) {
						await processFile(v, id, status)
					}
				} catch (error) {
					// A dependency failed in a way none of the rules cover; move on
					logger.warn('backgroundQueue', 'Background thumbnail failed', { fileId: id, error })
				}
			}
		} catch (error) {
			// The status request or an idle/pause wait failed: give up on this visit
			logger.warn('backgroundQueue', 'Background thumbnails stopped for this folder', error)
			v.ended = true
		}
		// Synchronous with the loop's last check: an id appended during any await above
		// was seen by the loop, and one appended from now on starts a new loop
		v.running = false
	}

	/**
	 * Start a loop for the visit unless one is already working on it.
	 *
	 * @param {Visit} v - The visit
	 */
	function ensureRunning(v) {
		if (v.running || v.ended || !isCurrent(v) || v.pending.length === 0) {
			return
		}
		v.running = true
		tail = tail.then(() => runVisit(v))
	}

	/**
	 * Drop what is known of a file, so the visit takes it as one it has not seen.
	 *
	 * @param {Visit} v - The visit
	 * @param {number} id - File id
	 */
	const forget = (v, id) => {
		v.known.delete(id)
		v.statuses.delete(id)
		v.pending = v.pending.filter((each) => each !== id)
	}

	return {
		/**
		 * Point the queue at the folder being shown. A new folder ends the current visit,
		 * aborting its job without skipping the file, and starts one with a fresh budget;
		 * the same folder again only adds ids it has not seen.
		 *
		 * @param {string} folderKey - Identifies the folder
		 * @param {number[]} fileIds - The folder's file ids, in display order
		 * @param {Set<number>} [visibleIds] - Ids on screen, processed first
		 */
		setFolder(folderKey, fileIds, visibleIds = new Set()) {
			if (halted) {
				return
			}
			if (!visit || visit.key !== folderKey) {
				visit?.controller.abort()
				visit = {
					key: folderKey,
					controller: new AbortController(),
					known: new Set(),
					unfetched: [],
					pending: [],
					statuses: new Map(),
					askedAt: new Map(),
					incomplete: new Map(),
					arrived: new Set(),
					budget: settings.folderBudgetMB * BYTES_PER_MB,
					ended: false,
					running: false,
				}
			}
			if (visit.ended) {
				return
			}
			enqueue(visit, fileIds ?? [], visibleIds)
			ensureRunning(visit)
		},

		/**
		 * Take the files that have a new version as not seen before, so the next `setFolder`
		 * that lists them gets them their thumbnail in the same visit. One being processed is
		 * finished first; the server turns its upload down as stale.
		 *
		 * So is a model skipped because it lacked some of them, once the last is there: a
		 * folder's files arrive in any order, and the model is often there before its textures.
		 *
		 * @param {Map<number, string>} versions - The files' current ETags, by file id
		 * @param {Set<string>} [names] - The files' names
		 */
		filesChanged(versions, names = new Set()) {
			for (const [id, etag] of versions) {
				const status = visit?.statuses.get(id)
				if (status && status.etag !== etag) {
					forget(visit, id)
					visit.incomplete.delete(id)
				}
			}
			const arrived = [...names].map(nameKey)
			arrived.forEach((name) => visit?.arrived.add(name))
			for (const [id, { etag, lacks, tries }] of visit?.incomplete ?? []) {
				const found = arrived.filter((name) => lacks.delete(name))
				if (found.length > 0 && lacks.size === 0 && tries <= MAX_COMPANION_RETRIES) {
					skips.unmarkSkipped?.(id, etag)
					forget(visit, id)
				}
			}
		},

		/**
		 * End the current visit: abort its job without skipping the file, and process
		 * nothing more until the next `setFolder`.
		 */
		stop() {
			visit?.controller.abort()
			visit = null
		},

		/**
		 * @return {Promise<void>} Resolves once the queue has no work left running, either
		 *   finished or stopped. A job that was aborted is waited for until it has wound
		 *   down, which the abort makes quick.
		 */
		async idle() {
			// A setFolder() made while waiting can chain another loop onto `tail`
			let settled
			do {
				settled = tail
				await settled
			} while (settled !== tail)
		},
	}
}
