/**
 * Has a CAD file read: in a worker of its own from the page, or in the calling thread when
 * that is already a worker (the thumbnailer) or when the page can start none. The engines
 * read a file in one call that can't be asked to stop, so Cancel loading ends the worker.
 */
import { generateFilePath } from '@nextcloud/router'
import { logger } from '../utils/logger.js'
import { openIfc } from './ifcReader.js'
import { readOcct } from './occtReader.js'

/** By engine: its worker, and what reads a job with it in this thread */
const ENGINES = {
	occt: {
		startWorker: async () => (await import('./createCadWorker.js')).createCadWorker(),
		openHere: async () => {
			const { getOcct } = await import('../loaders/occt-runtime.js')
			const occt = await getOcct()
			return (job) => readOcct(occt, job)
		},
	},
	ifc: {
		// The thumbnail worker's script, which has web-ifc: its 3.6 MB of JavaScript in a
		// worker of its own would be shipped a third time
		startWorker: async () => (await import('../thumbnails/createThumbnailWorker.js')).createThumbnailWorker(),
		openHere: openIfc,
	},
}

/** @return {DOMException} What a cancelled read ends with */
const abortError = () => new DOMException('Aborted', 'AbortError')

/**
 * @param {'occt'|'ifc'} engine - What reads the file
 * @param {object} options - Options
 * @param {AbortSignal} [options.signal] - Cancel loading: ends the worker, however far it is
 * @param {boolean} [options.inline] - Read here rather than in a new worker
 * @param {function(function(object): Promise<object>): Promise<T>} use - Reads what it needs
 *   with the function it is given, one job after the other; what a job is is the engine's
 * @return {Promise<T>} What `use` gives, once the worker is ended
 * @template T
 */
export async function withCadReader(engine, { signal, inline = typeof window === 'undefined' }, use) {
	let reader = null
	try {
		return await use(async (job) => {
			if (signal?.aborted) {
				throw abortError()
			}
			reader ??= await openReader(engine, signal, inline)
			return reader.read(job)
		})
	} finally {
		reader?.end()
	}
}

/**
 * @param {string} engine - What reads the file
 * @param {AbortSignal} [signal] - Cancel loading
 * @param {boolean} inline - Whether to read here
 * @return {Promise<{read: function(object): Promise<object>, end: function(): void}>} A reader
 */
async function openReader(engine, signal, inline) {
	if (!inline && typeof Worker === 'function') {
		try {
			return await openWorker(engine, signal)
		} catch (error) {
			if (signal?.aborted) {
				throw abortError()
			}
			logger.warn('readCad', 'No worker to read the file in; reading it on the page', { engine, error: error?.message })
		}
	}
	const read = await ENGINES[engine].openHere()
	return { read: async (job) => read(job).result, end: () => {} }
}

/**
 * @param {string} engine - What reads the file
 * @param {AbortSignal} [signal] - Cancel loading
 * @return {Promise<{read: function(object): Promise<object>, end: function(): void}>} A
 *   reader whose engine is ready; rejected when the worker or its engine will not start
 */
async function openWorker(engine, signal) {
	const appWebRoot = generateFilePath('threedviewer', '', '')
	const worker = await ENGINES[engine].startWorker()
	// Who waits for the worker's next answer, and why it will give none
	let waiting = null
	let stopped = null

	const stop = (reason) => {
		if (stopped) {
			return
		}
		stopped = reason
		signal?.removeEventListener('abort', cancel)
		worker.terminate()
		waiting?.reject(reason)
	}
	/** Cancel loading was pressed */
	function cancel() {
		stop(abortError())
	}
	const ask = (message) => new Promise((resolve, reject) => {
		if (stopped) {
			reject(stopped)
			return
		}
		waiting = { resolve, reject }
		worker.postMessage(message)
	})

	worker.onmessage = ({ data: { result, error } }) => {
		if (error) {
			waiting.reject(Object.assign(new Error(error.message), { name: error.name }))
		} else {
			waiting.resolve(result)
		}
	}
	worker.onerror = (event) => stop(new Error(event?.message || 'The CAD reader stopped'))
	signal?.addEventListener('abort', cancel, { once: true })
	if (signal?.aborted) {
		cancel()
	}

	const end = () => stop(new Error('The CAD reader was ended'))
	try {
		await ask({ open: engine, appWebRoot })
	} catch (error) {
		end()
		throw error
	}
	return { read: (job) => ask({ job }), end }
}
