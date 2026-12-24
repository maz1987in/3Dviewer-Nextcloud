import { createBackgroundQueue } from '../../../src/thumbnails/backgroundQueue.js'
import {
	EmptyModelError,
	ThumbnailBudgetError,
	ThumbnailEnvironmentError,
	ThumbnailIncompleteError,
	ThumbnailRefusedError,
	ThumbnailTimeoutError,
	ThumbnailTooLargeError,
} from '../../../src/thumbnails/errors.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const MB = 1048576
const PNG = { type: 'image/png', size: 4 }

/**
 * A promise with its settle functions, for steps the test releases by hand.
 *
 * @return {{promise: Promise, resolve: Function, reject: Function}}
 */
function deferred() {
	let resolve
	let reject
	const promise = new Promise((res, rej) => {
		resolve = res
		reject = rej
	})
	return { promise, resolve, reject }
}

/** Let every pending promise chain run to its next real wait. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

/**
 * @param {number} size - Bytes
 * @param {string} [name] - File name
 * @return {object} A stand-in for a File
 */
function fakeFile(size, name = 'f') {
	return { name, size, arrayBuffer: jest.fn(async () => new ArrayBuffer(8)) }
}

/**
 * @param {number} id - File id
 * @param {object} [overrides] - Fields to change
 * @return {object} A status entry for a file that needs a thumbnail
 */
function status(id, overrides = {}) {
	return {
		name: `model-${id}.glb`,
		dir: '/models',
		size: MB,
		etag: `etag-${id}`,
		canEdit: true,
		hasThumbnail: false,
		companions: 'any',
		...overrides,
	}
}

/**
 * Build a queue on fakes. Every fake succeeds immediately unless a test changes it.
 *
 * @param {object} [options] - Options
 * @param {Object<number, object>} [options.statuses] - Status by file id
 * @param {object} [options.settings] - Settings overrides
 * @return {object} The queue and its fakes
 */
function setup({ statuses = {}, settings = {} } = {}) {
	const table = new Map(Object.entries(statuses).map(([id, entry]) => [Number(id), entry]))
	const skipped = new Set()
	const resumeCallbacks = []
	const state = { paused: false, clock: 1000 }
	// Timers the queue set, which a test fires by hand
	const timers = []

	const deps = {
		settings: {
			enabled: true,
			background: true,
			maxFileSizeMB: 100,
			timeoutSeconds: 60,
			folderBudgetMB: 500,
			...settings,
		},
		api: {
			fetchStatus: jest.fn(async (ids) => new Map(ids.filter((id) => table.has(id)).map((id) => [id, table.get(id)]))),
			uploadThumbnail: jest.fn(async () => 'stored'),
			uploadModelStats: jest.fn(async () => 'stored'),
		},
		load: jest.fn(async (id) => ({ mainFile: fakeFile(table.get(id).size), dependencies: [] })),
		render: jest.fn(async () => PNG),
		skips: {
			isSkipped: jest.fn((id, etag) => skipped.has(`${id}:${etag}`)),
			markSkipped: jest.fn((id, etag) => skipped.add(`${id}:${etag}`)),
			unmarkSkipped: jest.fn((id, etag) => skipped.delete(`${id}:${etag}`)),
		},
		env: {
			isPaused: jest.fn(() => state.paused),
			onResume: jest.fn((cb) => resumeCallbacks.push(cb)),
			whenIdle: jest.fn(() => Promise.resolve()),
			now: jest.fn(() => state.clock),
			setTimer: jest.fn((cb, ms) => {
				const timer = { cb, ms, cancelled: false }
				timers.push(timer)
				return () => {
					timer.cancelled = true
				}
			}),
		},
		onThumbnail: jest.fn(),
	}

	const resume = () => {
		state.paused = false
		resumeCallbacks.splice(0).forEach((cb) => cb())
	}

	/** Fire every timer still pending, as if its time had come. */
	const fireTimers = () => timers.filter((timer) => !timer.cancelled).forEach((timer) => timer.cb())

	return { queue: createBackgroundQueue(deps), deps, table, skipped, state, resume, timers, fireTimers }
}

/**
 * A load that reports `bytes` received, then hangs until its signal fires and rejects the
 * way fetch does.
 *
 * @param {number} bytes - Bytes it pretends to have received before hanging
 * @return {Function} A `load` implementation
 */
function hangingLoad(bytes) {
	return (id, name, extension, dir, { signal, onBytes }) => new Promise((resolve, reject) => {
		onBytes(bytes)
		signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
	})
}

/**
 * @param {jest.Mock} load - The load fake
 * @return {number[]} The file ids it was called with, in order
 */
const loadedIds = (load) => load.mock.calls.map(([id]) => id)

describe('createBackgroundQueue', () => {
	it('visible files go first', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 3: status(3), 4: status(4) } })

		queue.setFolder('/models', [1, 2, 3, 4], new Set([4, 2]))
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([2, 4, 1, 3])
	})

	it('takes a folder of more files than a call can take', async () => {
		const { queue, deps } = setup()
		const ids = Array.from({ length: 200000 }, (_, i) => i + 1)

		queue.setFolder('/archive', ids, new Set([7]))
		await queue.idle()

		const asked = deps.api.fetchStatus.mock.calls.flatMap(([batch]) => batch)
		expect(asked).toHaveLength(200000)
		expect(asked[0]).toBe(7)
	})

	it('only one job runs at a time', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
		const renders = []
		deps.render.mockImplementation(() => {
			const step = deferred()
			renders.push(step)
			return step.promise
		})

		queue.setFolder('/models', [1, 2], new Set())
		await flush()

		expect(deps.load).toHaveBeenCalledTimes(1)
		expect(deps.render).toHaveBeenCalledTimes(1)
		expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()

		renders[0].resolve(PNG)
		await flush()

		expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(1)
		expect(deps.load).toHaveBeenCalledTimes(2)
		expect(deps.load.mock.invocationCallOrder[1]).toBeGreaterThan(deps.api.uploadThumbnail.mock.invocationCallOrder[0])

		renders[1].resolve(PNG)
		await queue.idle()
		expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(2)
	})

	it('skips read-only, existing, skipped, oversized and ambiguous files without loading them', async () => {
		const { queue, deps, skipped } = setup({
			settings: { maxFileSizeMB: 10 },
			statuses: {
				1: status(1, { canEdit: false }),
				2: status(2, { hasThumbnail: true }),
				3: status(3),
				4: status(4, { size: 10 * MB + 1 }),
				5: status(5, { name: 'climate.nc' }),
				6: status(6, { size: 10 * MB }),
			},
		})
		skipped.add('3:etag-3')

		queue.setFolder('/models', [1, 2, 3, 4, 5, 6], new Set())
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([6])
		expect(deps.skips.isSkipped).toHaveBeenCalledWith(3, 'etag-3')
		expect(deps.skips.markSkipped).not.toHaveBeenCalled()
	})

	it('stops the folder when the next file exceeds the budget, without skipping it', async () => {
		const { queue, deps } = setup({
			settings: { folderBudgetMB: 500, maxFileSizeMB: 2048 },
			statuses: {
				1: status(1, { size: 300 * MB }),
				2: status(2, { size: 300 * MB }),
				// Would fit, but the folder has stopped
				3: status(3, { size: MB }),
			},
		})

		queue.setFolder('/models', [1, 2, 3], new Set())
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([1])
		expect(deps.skips.markSkipped).not.toHaveBeenCalled()
	})

	it('skips a file larger than the whole folder budget and goes on with the next', async () => {
		// No visit could ever download it, so ending the visit at it would stop every
		// visit to this folder at the same file
		const { queue, deps } = setup({
			settings: { folderBudgetMB: 500, maxFileSizeMB: 2048 },
			statuses: {
				1: status(1, { size: 600 * MB }),
				2: status(2, { size: 10 * MB }),
			},
		})

		queue.setFolder('/models', [1, 2], new Set())
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([2])
		expect(deps.skips.markSkipped).toHaveBeenCalledTimes(1)
		expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
		expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(2, 'etag-2', PNG)
	})

	it('ends the visit at a file that fits a whole budget but not what is left, without skipping it', async () => {
		const { queue, deps } = setup({
			settings: { folderBudgetMB: 500, maxFileSizeMB: 2048 },
			statuses: {
				1: status(1, { size: 300 * MB }),
				// 300 MB left; fits a fresh budget, so the next visit tries it
				2: status(2, { size: 400 * MB }),
				3: status(3, { size: MB }),
			},
		})

		queue.setFolder('/models', [1, 2, 3], new Set())
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([1])
		expect(deps.skips.markSkipped).not.toHaveBeenCalled()
	})

	it('counts dependency bytes against the budget', async () => {
		const { queue, deps } = setup({
			settings: { folderBudgetMB: 50 },
			statuses: { 1: status(1, { size: 10 * MB, name: 'part.obj' }), 2: status(2, { size: 10 * MB }) },
		})
		// 10 MB of model plus 35 MB of materials and textures leaves 5 MB
		deps.load.mockImplementationOnce(async () => ({
			mainFile: fakeFile(10 * MB),
			dependencies: [fakeFile(5 * MB, 'part.mtl'), fakeFile(30 * MB, 'texture.png')],
		}))

		queue.setFolder('/models', [1, 2], new Set())
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([1])
		expect(deps.render.mock.calls[0][0].additionalFiles).toHaveLength(2)
	})

	it('a timeout marks the file skipped for that etag', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
		deps.render.mockRejectedValueOnce(new ThumbnailTimeoutError(60000))

		queue.setFolder('/models', [1, 2], new Set())
		await queue.idle()

		expect(deps.skips.markSkipped).toHaveBeenCalledTimes(1)
		expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
		expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(1)
		expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(2, 'etag-2', PNG)
	})

	it('an empty model is skipped, not uploaded', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1) } })
		deps.render.mockRejectedValueOnce(new EmptyModelError())

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
		expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()
		expect(deps.onThumbnail).not.toHaveBeenCalled()
	})

	it('stale upload neither stores nor skips', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
		deps.api.uploadThumbnail.mockResolvedValueOnce('stale')

		queue.setFolder('/models', [1, 2], new Set())
		await queue.idle()

		expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		expect(deps.onThumbnail).toHaveBeenCalledTimes(1)
		expect(deps.onThumbnail).toHaveBeenCalledWith(2, PNG, 'etag-2')
		expect(loadedIds(deps.load)).toEqual([1, 2])
	})

	it('leaving the folder aborts the current job without skipping it', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 9: status(9) } })
		let signal
		deps.render.mockImplementationOnce((job, options) => {
			signal = options.signal
			return new Promise((resolve, reject) => {
				options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
			})
		})

		queue.setFolder('/models', [1, 2], new Set())
		await flush()
		expect(signal.aborted).toBe(false)

		queue.setFolder('/other', [9], new Set())
		expect(signal.aborted).toBe(true)
		await queue.idle()

		expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		expect(deps.api.uploadThumbnail).not.toHaveBeenCalledWith(1, expect.anything(), expect.anything())
		// The rest of the old folder is dropped; the new one is worked through
		expect(loadedIds(deps.load)).toEqual([1, 9])
		expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(9, 'etag-9', PNG)
	})

	it('a new folder visit gets a fresh budget', async () => {
		const { queue, deps } = setup({
			settings: { folderBudgetMB: 500, maxFileSizeMB: 2048 },
			statuses: {
				1: status(1, { size: 300 * MB }),
				2: status(2, { size: 300 * MB }),
				3: status(3, { size: 300 * MB }),
			},
		})

		queue.setFolder('/a', [1, 2], new Set())
		await queue.idle()
		expect(loadedIds(deps.load)).toEqual([1])

		queue.setFolder('/b', [3], new Set())
		await queue.idle()
		expect(loadedIds(deps.load)).toEqual([1, 3])

		// Coming back to the first folder is a new visit too
		queue.setFolder('/a', [1, 2], new Set())
		await queue.idle()
		expect(loadedIds(deps.load)).toEqual([1, 3, 1])
	})

	it('waits while paused and resumes', async () => {
		const { queue, deps, state, resume } = setup({ statuses: { 1: status(1) } })
		state.paused = true

		queue.setFolder('/models', [1], new Set())
		await flush()
		await flush()

		expect(deps.env.onResume).toHaveBeenCalled()
		expect(deps.load).not.toHaveBeenCalled()

		resume()
		await queue.idle()

		expect(loadedIds(deps.load)).toEqual([1])
		expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(1)
	})

	it('calls onThumbnail after a stored upload', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1) } })

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
		expect(deps.onThumbnail).toHaveBeenCalledWith(1, PNG, 'etag-1')
		expect(deps.onThumbnail.mock.invocationCallOrder[0]).toBeGreaterThan(deps.api.uploadThumbnail.mock.invocationCallOrder[0])
	})

	describe('ordering and status', () => {
		it('fetches the status once, before any download, and uploads with its etag', async () => {
			const { queue, deps, table } = setup({ statuses: { 1: status(1), 2: status(2) } })
			// The file is edited while it downloads; the queue must not pick up the new etag
			deps.load.mockImplementationOnce(async () => {
				table.set(1, status(1, { etag: 'etag-1-edited' }))
				return { mainFile: fakeFile(MB), dependencies: [] }
			})
			deps.api.uploadThumbnail.mockImplementation(async (id, etag) => (etag === 'etag-1' ? 'stale' : 'stored'))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.api.fetchStatus).toHaveBeenCalledTimes(1)
			expect(deps.api.fetchStatus).toHaveBeenCalledWith([1, 2])
			expect(deps.api.fetchStatus.mock.invocationCallOrder[0]).toBeLessThan(deps.load.mock.invocationCallOrder[0])
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
			// 412 is safe: the next visit sees the new version
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})

		it('the same folder with new ids only appends the new ones', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 3: status(3) } })

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()
			queue.setFolder('/models', [1, 2, 3], new Set([1]))
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 2, 3])
			expect(deps.api.fetchStatus.mock.calls).toEqual([[[1, 2]], [[3]]])
		})

		it('appending to a running folder keeps its job and its budget', async () => {
			const { queue, deps } = setup({
				settings: { folderBudgetMB: 500, maxFileSizeMB: 2048 },
				statuses: { 1: status(1, { size: 300 * MB }), 2: status(2, { size: 300 * MB }) },
			})
			const render = deferred()
			let signal
			deps.render.mockImplementationOnce((job, options) => {
				signal = options.signal
				return render.promise
			})

			queue.setFolder('/models', [1], new Set())
			await flush()
			queue.setFolder('/models', [1, 2], new Set())
			expect(signal.aborted).toBe(false)

			render.resolve(PNG)
			await queue.idle()

			// 300 MB of the 500 MB are spent, so the second 300 MB file stops the folder
			expect(loadedIds(deps.load)).toEqual([1])
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
		})

		it('takes the extension from the status name, lower case after the last dot', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'Bracket.v2.GLB', dir: '/parts', companions: undefined }) } })

			queue.setFolder('/parts', [1], new Set())
			await queue.idle()

			expect(deps.load).toHaveBeenCalledWith(1, 'Bracket.v2.GLB', 'glb', '/parts', {
				signal: expect.any(AbortSignal),
				budgetBytes: 500 * MB,
				companions: 'none',
				onBytes: expect.any(Function),
			})
			expect(deps.render.mock.calls[0][0]).toEqual({
				extension: 'glb',
				buffer: expect.any(ArrayBuffer),
				additionalFiles: [],
				name: 'Bracket.v2.GLB',
				measure: true,
				onStats: expect.any(Function),
			})
		})

		it('ignores files the status does not list', async () => {
			const { queue, deps } = setup({ statuses: { 2: status(2) } })

			queue.setFolder('/models', [1, 2], new Set([1]))
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([2])
		})
	})

	describe('models the server draws meanwhile', () => {
		// The Files app asks the server for a preview of every row it shows, and the server
		// draws many formats itself: what was missing when the folder opened may not be now

		// Those the server draws, whose status is soon old
		const drawable = (id, overrides = {}) => status(id, { serverDraws: true, ...overrides })

		it('a model the server drew while another was processed is not downloaded', async () => {
			const { queue, deps, table, state } = setup({ statuses: { 1: drawable(1), 2: drawable(2), 3: drawable(3), 4: drawable(4) } })
			deps.load.mockImplementationOnce(async () => {
				state.clock += 5000
				table.set(2, drawable(2, { hasThumbnail: true }))
				table.set(3, drawable(3, { hasThumbnail: true }))
				return { mainFile: fakeFile(MB) }
			})

			queue.setFolder('/models', [1, 2, 3, 4], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 4])
			// One more question for all that wait, not one per file
			expect(deps.api.fetchStatus.mock.calls).toEqual([[[1, 2, 3, 4]], [[2, 3, 4]]])
		})

		it('asks again about at most 20 at a time, and not about those that need nothing', async () => {
			const ids = Array.from({ length: 40 }, (_, i) => i + 1)
			const { queue, deps, table, state } = setup({
				statuses: Object.fromEntries(ids.map((id) => [id, drawable(id, { canEdit: id !== 3 })])),
			})
			deps.load.mockImplementationOnce(async () => {
				state.clock += 5000
				ids.forEach((id) => table.set(id, drawable(id, { hasThumbnail: true })))
				return { mainFile: fakeFile(MB) }
			})

			queue.setFolder('/models', ids, new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1])
			expect(deps.api.fetchStatus.mock.calls.map(([asked]) => asked)).toEqual([
				ids,
				[2, ...ids.slice(3, 22)],
				ids.slice(22),
			])
		})

		it('a new version found by asking again is uploaded under its own etag', async () => {
			const { queue, deps, table, state } = setup({ statuses: { 1: drawable(1), 2: drawable(2) } })
			deps.load.mockImplementationOnce(async () => {
				state.clock += 5000
				table.set(2, drawable(2, { etag: 'etag-2-edited' }))
				return { mainFile: fakeFile(MB) }
			})

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.api.uploadThumbnail).toHaveBeenLastCalledWith(2, 'etag-2-edited', PNG)
		})

		it('a file deleted meanwhile is left out', async () => {
			const { queue, deps, table, state } = setup({ statuses: { 1: drawable(1), 2: drawable(2) } })
			deps.load.mockImplementationOnce(async () => {
				state.clock += 5000
				table.delete(2)
				return { mainFile: fakeFile(MB) }
			})

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1])
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})

		it('a model drawn meanwhile does not end the visit for being over the budget left', async () => {
			const { queue, deps, table, state } = setup({
				settings: { folderBudgetMB: 50 },
				statuses: { 1: drawable(1, { size: 30 * MB }), 2: drawable(2, { size: 30 * MB }), 3: drawable(3) },
			})
			deps.load.mockImplementationOnce(async () => {
				state.clock += 5000
				table.set(2, drawable(2, { size: 30 * MB, hasThumbnail: true }))
				return { mainFile: fakeFile(30 * MB) }
			})

			queue.setFolder('/models', [1, 2, 3], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 3])
		})

		it('a model only the browser can draw is asked about again after a minute, not for every file', async () => {
			const ids = Array.from({ length: 40 }, (_, i) => i + 1)
			const { queue, deps, table, state } = setup({
				statuses: Object.fromEntries(ids.map((id) => [id, status(id, { name: `part-${id}.step` })])),
			})
			deps.load.mockImplementation(async (id) => {
				state.clock += 3000
				return { mainFile: fakeFile(table.get(id).size) }
			})

			queue.setFolder('/models', ids, new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual(ids)
			expect(deps.api.fetchStatus.mock.calls.map(([asked]) => asked)).toEqual([ids, ids.slice(21)])
		})

		it('goes on with what it knows when it could not ask again', async () => {
			const { queue, deps, state } = setup({ statuses: { 1: drawable(1), 2: drawable(2), 3: drawable(3) } })
			deps.load.mockImplementation(async () => {
				state.clock += 5000
				return { mainFile: fakeFile(MB) }
			})
			const { fetchStatus } = deps.api
			const answer = fetchStatus.getMockImplementation()
			fetchStatus.mockImplementationOnce(answer).mockRejectedValueOnce(new Error('502'))

			queue.setFolder('/models', [1, 2, 3], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 2, 3])
			// A later file is asked about as before
			expect(fetchStatus).toHaveBeenCalledTimes(3)
		})

		it('files only the browser can draw go before those the server may draw', async () => {
			const byServer = { serverDraws: true, size: 20 * MB }
			const { queue, deps } = setup({
				settings: { folderBudgetMB: 50 },
				statuses: {
					1: status(1, { name: 'a.stl', ...byServer }),
					2: status(2, { name: 'b.stl', ...byServer }),
					3: status(3, { name: 'c.stl', ...byServer }),
					4: status(4, { name: 'd.step', size: 5 * MB, serverDraws: false }),
					5: status(5, { name: 'e.ifc', size: 5 * MB, serverDraws: false }),
				},
			})

			queue.setFolder('/models', [1, 2, 3, 4, 5], new Set([2, 5]))
			await queue.idle()

			// On screen first in each group; the budget runs out on the server's
			expect(loadedIds(deps.load)).toEqual([5, 4, 2, 1])
		})
	})

	describe('files replaced in the open folder', () => {
		it('a new version is made a thumbnail for in the same visit', async () => {
			const { queue, deps, table } = setup({ statuses: { 1: status(1), 2: status(2) } })
			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			table.set(1, status(1, { etag: 'etag-1-new' }))
			queue.filesChanged(new Map([[1, 'etag-1-new'], [2, 'etag-2']]))
			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 2, 1])
			expect(deps.api.uploadThumbnail).toHaveBeenLastCalledWith(1, 'etag-1-new', PNG)
			expect(deps.onThumbnail).toHaveBeenLastCalledWith(1, PNG, 'etag-1-new')
		})

		it('one replaced while it is processed is taken again after, and one still waiting is taken once', async () => {
			const { queue, deps, table } = setup({ statuses: { 1: status(1), 2: status(2, { hasThumbnail: true }) } })
			deps.api.uploadThumbnail.mockResolvedValueOnce('stale')
			deps.load.mockImplementationOnce(async () => {
				table.set(1, status(1, { etag: 'etag-1-new' }))
				table.set(2, status(2, { etag: 'etag-2-new' }))
				queue.filesChanged(new Map([[1, 'etag-1-new'], [2, 'etag-2-new']]))
				queue.setFolder('/models', [1, 2], new Set())
				return { mainFile: fakeFile(MB) }
			})

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.api.uploadThumbnail.mock.calls.map(([, etag]) => etag)).toEqual(['etag-1', 'etag-1-new', 'etag-2-new'])
		})

		it('files it was never given, and a page without a visit, are left alone', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1) } })
			expect(() => queue.filesChanged(new Map([[1, 'x']]))).not.toThrow()
			queue.setFolder('/models', [], new Set())
			queue.filesChanged(new Map([[1, 'x']]))
			await queue.idle()
			expect(deps.api.fetchStatus).not.toHaveBeenCalled()
		})
	})

	describe('time limit', () => {
		it('passes the time left after loading to render', async () => {
			const { queue, deps, state } = setup({ settings: { timeoutSeconds: 30 }, statuses: { 1: status(1) } })
			deps.load.mockImplementationOnce(async () => {
				state.clock += 12000
				return { mainFile: fakeFile(MB), dependencies: [] }
			})

			queue.setFolder('/models', [1], new Set())
			await queue.idle()

			expect(deps.render.mock.calls[0][1]).toEqual({ timeoutMs: 18000, signal: expect.any(AbortSignal) })
		})

		it('a load that uses up the time limit marks the file skipped without rendering', async () => {
			const { queue, deps, state } = setup({
				settings: { timeoutSeconds: 30, folderBudgetMB: 50 },
				statuses: { 1: status(1, { size: 20 * MB }), 2: status(2, { size: 20 * MB }) },
			})
			deps.load.mockImplementationOnce(async () => {
				state.clock += 30000
				return { mainFile: fakeFile(40 * MB), dependencies: [] }
			})

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
			expect(deps.render).not.toHaveBeenCalled()
			// The bytes were still downloaded, so they still count: 10 MB left is too little for file 2
			expect(loadedIds(deps.load)).toEqual([1])
		})
	})

	describe('failures', () => {
		it('a failed load marks the file skipped and moves on', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			deps.load.mockRejectedValueOnce(new Error('404'))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
			expect(deps.render).toHaveBeenCalledTimes(1)
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(2, 'etag-2', PNG)
		})

		it('a loader error on a file that downloaded fine marks it skipped', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1) } })
			deps.render.mockRejectedValueOnce(new Error('Invalid FBX file'))

			queue.setFolder('/models', [1], new Set())
			await queue.idle()

			expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
			expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()
		})

		it('exists, forbidden and error uploads move on without skipping', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 3: status(3) } })
			deps.api.uploadThumbnail
				.mockResolvedValueOnce('exists')
				.mockResolvedValueOnce('forbidden')
				.mockResolvedValueOnce('error')

			queue.setFolder('/models', [1, 2, 3], new Set())
			await queue.idle()

			expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(3)
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			expect(deps.onThumbnail).not.toHaveBeenCalled()
		})

		it('a failing status request ends the folder quietly', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1) } })
			deps.api.fetchStatus.mockRejectedValueOnce(new Error('Network Error'))

			queue.setFolder('/models', [1], new Set())
			await expect(queue.idle()).resolves.toBeUndefined()

			expect(deps.load).not.toHaveBeenCalled()
		})

		it('a throwing dependency never escapes the queue', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			deps.onThumbnail.mockImplementation(() => {
				throw new Error('preview refresh failed')
			})
			deps.skips.isSkipped.mockImplementationOnce(() => {
				throw new Error('storage')
			})

			queue.setFolder('/models', [1, 2], new Set())
			await expect(queue.idle()).resolves.toBeUndefined()

			// The second file is still processed after the first one threw
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(2, 'etag-2', PNG)
		})

		it('a rejecting whenIdle ends the folder quietly', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			deps.env.whenIdle.mockRejectedValueOnce(new Error('gone'))

			queue.setFolder('/models', [1, 2], new Set())
			await expect(queue.idle()).resolves.toBeUndefined()

			expect(deps.load).not.toHaveBeenCalled()
		})
	})

	describe('leaving and stopping', () => {
		it('a load that finishes after the folder changed is discarded', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 9: status(9) } })
			const load = deferred()
			deps.load.mockImplementationOnce(() => load.promise)

			queue.setFolder('/models', [1], new Set())
			await flush()
			queue.setFolder('/other', [9], new Set())
			await flush()

			// A load that ignores its signal is still waited for, so two never overlap
			expect(loadedIds(deps.load)).toEqual([1])

			load.resolve({ mainFile: fakeFile(MB), dependencies: [] })
			await queue.idle()

			expect(deps.render).toHaveBeenCalledTimes(1)
			expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(1)
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(9, 'etag-9', PNG)
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})

		it('stop() aborts the current job without skipping and idle() resolves', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			let signal
			deps.render.mockImplementationOnce((job, options) => {
				signal = options.signal
				return new Promise((resolve, reject) => {
					options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
				})
			})

			queue.setFolder('/models', [1, 2], new Set())
			await flush()
			queue.stop()
			await queue.idle()

			expect(signal.aborted).toBe(true)
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()
			expect(loadedIds(deps.load)).toEqual([1])
		})

		it('a render that resolves after the folder changed is not uploaded', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1) } })
			const render = deferred()
			deps.render.mockImplementationOnce(() => render.promise)

			queue.setFolder('/models', [1], new Set())
			await flush()
			queue.stop()
			render.resolve(PNG)
			await queue.idle()

			expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})

		it('stop() while paused lets idle() resolve', async () => {
			const { queue, deps, state } = setup({ statuses: { 1: status(1) } })
			state.paused = true

			queue.setFolder('/models', [1], new Set())
			await flush()
			queue.stop()
			await queue.idle()

			expect(deps.load).not.toHaveBeenCalled()
		})

		it('stop() while waiting for an idle moment lets idle() resolve', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1) } })
			deps.env.whenIdle.mockImplementation(() => new Promise(() => {}))

			queue.setFolder('/models', [1], new Set())
			await flush()
			queue.stop()
			await queue.idle()

			expect(deps.load).not.toHaveBeenCalled()
		})

		it('idle() resolves when there is nothing to do', async () => {
			const { queue, deps } = setup()

			await expect(queue.idle()).resolves.toBeUndefined()
			queue.setFolder('/empty', [], new Set())
			await expect(queue.idle()).resolves.toBeUndefined()
			expect(deps.load).not.toHaveBeenCalled()
		})

		it('awaits an idle moment before each file', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			const moments = []
			deps.env.whenIdle.mockImplementation(() => {
				const moment = deferred()
				moments.push(moment)
				return moment.promise
			})

			queue.setFolder('/models', [1, 2], new Set())
			await flush()
			expect(deps.load).not.toHaveBeenCalled()

			moments[0].resolve()
			await flush()
			expect(loadedIds(deps.load)).toEqual([1])
			expect(moments).toHaveLength(2)

			moments[1].resolve()
			await queue.idle()
			expect(loadedIds(deps.load)).toEqual([1, 2])
		})
	})

	describe('aborting downloads', () => {
		it('gives the load one signal, the budget left and a byte counter', async () => {
			const { queue, deps } = setup({
				settings: { folderBudgetMB: 50 },
				statuses: { 1: status(1, { size: 10 * MB }), 2: status(2, { size: 10 * MB }) },
			})

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			const [first, second] = deps.load.mock.calls.map((call) => call[4])
			expect(first.budgetBytes).toBe(50 * MB)
			// The first file's 10 MB are spent
			expect(second.budgetBytes).toBe(40 * MB)
			expect(first.signal).not.toBe(second.signal)
		})

		it('charges what a load received, not each file it returned: one download can serve two paths', async () => {
			const { queue, deps } = setup({
				settings: { folderBudgetMB: 50 },
				statuses: { 1: status(1, { size: MB }), 2: status(2, { size: MB }) },
			})
			const texture = fakeFile(10 * MB)
			deps.load.mockImplementationOnce(async (id, name, extension, dir, { onBytes }) => {
				onBytes(11 * MB)
				// A stage naming one texture by two paths: one download, a File for each path
				return { mainFile: fakeFile(MB), dependencies: [texture, fakeFile(10 * MB)] }
			})

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.load.mock.calls[1][4].budgetBytes).toBe(39 * MB)
		})

		it('an abort at the deadline mid-download marks the file skipped and counts the bytes received', async () => {
			const { queue, deps, timers, fireTimers } = setup({
				settings: { timeoutSeconds: 30, folderBudgetMB: 50 },
				statuses: { 1: status(1, { size: 40 * MB }), 2: status(2, { size: 25 * MB }) },
			})
			let signal
			deps.load.mockImplementationOnce((id, name, extension, dir, options) => {
				signal = options.signal
				return hangingLoad(30 * MB)(id, name, extension, dir, options)
			})

			queue.setFolder('/models', [1, 2], new Set())
			await flush()
			expect(timers[0].ms).toBe(30000)
			expect(signal.aborted).toBe(false)

			fireTimers()
			expect(signal.aborted).toBe(true)
			await queue.idle()

			expect(deps.skips.markSkipped).toHaveBeenCalledWith(1, 'etag-1')
			expect(deps.render).not.toHaveBeenCalled()
			// 30 MB of the 50 MB arrived before the abort, so the 25 MB file no longer fits
			expect(loadedIds(deps.load)).toEqual([1])
			expect(deps.skips.markSkipped).toHaveBeenCalledTimes(1)
		})

		it('leaving the folder mid-download aborts the request without skipping the file', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 9: status(9) } })
			let signal
			deps.load.mockImplementationOnce((id, name, extension, dir, options) => {
				signal = options.signal
				return hangingLoad(MB / 2)(id, name, extension, dir, options)
			})

			queue.setFolder('/models', [1], new Set())
			await flush()
			expect(signal.aborted).toBe(false)

			queue.setFolder('/other', [9], new Set())
			expect(signal.aborted).toBe(true)
			await queue.idle()

			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			expect(loadedIds(deps.load)).toEqual([1, 9])
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(9, 'etag-9', PNG)
		})

		it('stop() mid-download aborts the request without skipping the file', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1) } })
			let signal
			deps.load.mockImplementationOnce((id, name, extension, dir, options) => {
				signal = options.signal
				return hangingLoad(0)(id, name, extension, dir, options)
			})

			queue.setFolder('/models', [1], new Set())
			await flush()
			queue.stop()
			await queue.idle()

			expect(signal.aborted).toBe(true)
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})

		it('cancels the deadline once the download is done', async () => {
			const { queue, timers } = setup({ statuses: { 1: status(1) } })

			queue.setFolder('/models', [1], new Set())
			await queue.idle()

			expect(timers).toHaveLength(1)
			expect(timers[0].cancelled).toBe(true)
		})

		it('a main file bigger than the budget left ends the visit without skipping it', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			deps.load.mockRejectedValueOnce(new ThumbnailBudgetError(MB))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1])
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})
	})

	describe('environment failures', () => {
		it('a network error or 5xx on download never marks the file skipped', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 3: status(3) } })
			deps.load
				.mockRejectedValueOnce(new ThumbnailEnvironmentError('Network error'))
				.mockRejectedValueOnce(new ThumbnailEnvironmentError('HTTP 503'))

			queue.setFolder('/models', [1, 2, 3], new Set())
			await queue.idle()

			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(3, 'etag-3', PNG)
		})

		it('a worker that fails to start or crashes never marks the file skipped', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
			deps.render.mockRejectedValueOnce(new ThumbnailEnvironmentError('Thumbnail worker crashed'))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(2, 'etag-2', PNG)
		})

		it('the breaker stops the page after three failures in a row', async () => {
			const statuses = Object.fromEntries([1, 2, 3, 4, 5, 9].map((id) => [id, status(id)]))
			const { queue, deps } = setup({ statuses })
			deps.load.mockRejectedValueOnce(new ThumbnailEnvironmentError('Network error'))
			deps.render
				.mockRejectedValueOnce(new ThumbnailEnvironmentError('Thumbnail worker crashed'))
				.mockRejectedValueOnce(new Error('Invalid model'))

			queue.setFolder('/models', [1, 2, 3, 4, 5], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 2, 3])
			// Only the parse error is the file's; the other two are the environment's
			expect(deps.skips.markSkipped.mock.calls).toEqual([[3, 'etag-3']])
			expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()

			// Nothing more on this page, not even in another folder
			queue.setFolder('/other', [9], new Set())
			await queue.idle()
			expect(loadedIds(deps.load)).toEqual([1, 2, 3])
		})

		it('models the worker refused are skipped and never trip the breaker', async () => {
			// Three crafted models in a row, then an ordinary file: had the refusals counted,
			// the breaker would have stopped the page before the fourth was loaded (R19)
			const statuses = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, status(id)]))
			const { queue, deps } = setup({ statuses })
			const refusal = () => new ThumbnailRefusedError('Refused to load https://evil.example/x.png: not one of the model\'s files')
			deps.render
				.mockRejectedValueOnce(refusal())
				.mockRejectedValueOnce(refusal())
				.mockRejectedValueOnce(refusal())

			queue.setFolder('/models', [1, 2, 3, 4], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 2, 3, 4])
			expect(deps.skips.markSkipped.mock.calls).toEqual([[1, 'etag-1'], [2, 'etag-2'], [3, 'etag-3']])
			expect(deps.api.uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([4])

			// Still running: another folder is worked on
			queue.setFolder('/other', [5], new Set())
			await queue.idle()
			expect(loadedIds(deps.load)).toEqual([1, 2, 3, 4, 5])
		})

		it('refusals neither add to nor clear the failures in a row', async () => {
			const statuses = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, status(id)]))
			const { queue, deps } = setup({ statuses })
			const crash = () => new ThumbnailEnvironmentError('Thumbnail worker crashed')
			deps.render
				.mockRejectedValueOnce(crash())
				.mockRejectedValueOnce(new ThumbnailRefusedError('Refused to load x'))
				.mockRejectedValueOnce(crash())
				.mockRejectedValueOnce(crash())

			queue.setFolder('/models', [1, 2, 3, 4, 5], new Set())
			await queue.idle()

			// Three crashes with a refusal between them still make three in a row
			expect(loadedIds(deps.load)).toEqual([1, 2, 3, 4])
			expect(deps.skips.markSkipped.mock.calls).toEqual([[2, 'etag-2']])
		})

		it('a model too large to parse is skipped, and like a timeout does not count toward the breaker', async () => {
			const statuses = Object.fromEntries([1, 2, 3, 4, 5].map((id) => [id, status(id)]))
			const { queue, deps } = setup({ statuses })
			const tooLarge = () => new ThumbnailTooLargeError('XML document too large for a background thumbnail')
			deps.render
				.mockRejectedValueOnce(tooLarge())
				.mockRejectedValueOnce(tooLarge())
				.mockRejectedValueOnce(tooLarge())

			queue.setFolder('/models', [1, 2, 3, 4, 5], new Set())
			await queue.idle()

			// Each is skipped for its version, and three in a row do not stop the page
			expect(deps.skips.markSkipped.mock.calls).toEqual([[1, 'etag-1'], [2, 'etag-2'], [3, 'etag-3']])
			expect(deps.api.uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([4, 5])
		})

		it('timeouts and empty models do not trip the breaker, and a success resets it', async () => {
			const statuses = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((id) => [id, status(id)]))
			const { queue, deps } = setup({ statuses })
			const crash = () => new ThumbnailEnvironmentError('Thumbnail worker crashed')
			deps.render
				.mockRejectedValueOnce(crash())
				.mockRejectedValueOnce(crash())
				.mockRejectedValueOnce(new ThumbnailTimeoutError(60000))
				.mockResolvedValueOnce(PNG)
				.mockRejectedValueOnce(crash())
				.mockRejectedValueOnce(crash())

			queue.setFolder('/models', [1, 2, 3, 4, 5, 6, 7], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 2, 3, 4, 5, 6, 7])
			expect(deps.api.uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([4, 7])
			expect(deps.skips.markSkipped.mock.calls).toEqual([[3, 'etag-3']])
		})
	})

	describe('companions that were not fetched', () => {
		// A thumbnail is written once per version and never replaced, so a model rendered
		// without a companion would keep that degraded picture for good (R15)

		it('a companion dropped for the budget ends the visit: no render, no upload, no skip', async () => {
			const { queue, deps } = setup({
				settings: { folderBudgetMB: 100 },
				statuses: { 1: status(1, { name: 'chair.obj' }), 2: status(2) },
			})
			deps.load.mockImplementationOnce(async () => ({
				mainFile: fakeFile(MB, 'chair.obj'),
				dependencies: [fakeFile(1024, 'chair.mtl')],
				missingFiles: ['wood.png'],
				budgetReached: true,
				bytesNeeded: 60 * MB,
			}))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.render).not.toHaveBeenCalled()
			expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			// The visit is over: the next file waits for a fresh budget too
			expect(loadedIds(deps.load)).toEqual([1])
		})

		it('the next visit, with a fresh budget, tries the file again', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'chair.obj' }) } })
			deps.load.mockImplementationOnce(async () => ({
				mainFile: fakeFile(MB, 'chair.obj'),
				dependencies: [],
				missingFiles: ['chair.mtl'],
				budgetReached: true,
				bytesNeeded: 2 * MB,
			}))

			queue.setFolder('/models', [1], new Set())
			await queue.idle()
			queue.setFolder('/elsewhere', [], new Set())
			queue.setFolder('/models', [1], new Set())
			await queue.idle()

			expect(loadedIds(deps.load)).toEqual([1, 1])
			expect(deps.api.uploadThumbnail).toHaveBeenCalledTimes(1)
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
		})

		it('a model that needs more than the whole folder budget is skipped, so it is not downloaded every visit', async () => {
			const { queue, deps } = setup({
				settings: { folderBudgetMB: 50 },
				statuses: { 1: status(1, { name: 'scene.gltf' }), 2: status(2) },
			})
			// One companion alone is larger than the whole budget
			deps.load.mockImplementationOnce(async () => ({
				mainFile: fakeFile(MB, 'scene.gltf'),
				dependencies: [],
				missingFiles: ['scene.bin'],
				budgetReached: true,
				bytesNeeded: MB + 80 * MB,
			}))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			expect(deps.render).not.toHaveBeenCalledWith(expect.objectContaining({ extension: 'gltf' }), expect.anything())
			expect(deps.skips.markSkipped.mock.calls).toEqual([[1, 'etag-1']])
			// What is left of the budget still serves the rest of the folder
			expect(loadedIds(deps.load)).toEqual([1, 2])
			expect(deps.api.uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([2])
		})

		it('a declared texture that is missing marks the file skipped without rendering it', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'chair.obj' }), 2: status(2) } })
			deps.load.mockImplementationOnce(async () => ({
				mainFile: fakeFile(MB, 'chair.obj'),
				dependencies: [fakeFile(1024, 'chair.mtl')],
				missingFiles: ['textures/wood.png'],
				budgetReached: false,
			}))

			queue.setFolder('/models', [1, 2], new Set())
			await queue.idle()

			// For now: it may still be uploading. The viewer, which also searches the folder's
			// subfolders, makes the first thumbnail of one that really is not there
			expect(deps.skips.markSkipped.mock.calls).toEqual([[1, 'etag-1', { temporary: true }]])
			expect(deps.render).toHaveBeenCalledTimes(1)
			expect(deps.render.mock.calls[0][0].extension).toBe('glb')
			expect(deps.api.uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([2])
		})

		describe('while they are being uploaded', () => {
			const without = (...names) => async () => ({ mainFile: fakeFile(MB, 'chair.obj'), missingFiles: names })

			it('the model is tried again in the same visit once the file it lacked is there', async () => {
				const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'chair.obj' }) } })
				deps.load.mockImplementationOnce(without('textures/Wood.png', 'metal.png'))
				queue.setFolder('/models', [1], new Set())
				await queue.idle()

				// Another file says nothing about it
				queue.filesChanged(new Map([[7, 'e7']]), new Set(['readme.md']))
				queue.setFolder('/models', [1], new Set())
				await queue.idle()
				expect(loadedIds(deps.load)).toEqual([1])

				queue.filesChanged(new Map([[8, 'e8']]), new Set(['wood.png']))
				queue.setFolder('/models', [1], new Set())
				await queue.idle()
				expect(loadedIds(deps.load)).toEqual([1, 1])
				expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
			})

			it('is tried again three times at most, since each try downloads it', async () => {
				const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'chair.obj' }) } })
				deps.load.mockImplementation(without('wood.png'))

				for (let i = 0; i < 6; i++) {
					queue.setFolder('/models', [1], new Set())
					await queue.idle()
					queue.filesChanged(new Map([[8, `e${i}`]]), new Set(['wood.png']))
				}

				expect(deps.load).toHaveBeenCalledTimes(4)
				expect(deps.api.uploadThumbnail).not.toHaveBeenCalled()
			})

			it('one that names a file out of reach is not looked at again, as no upload brings it nearer', async () => {
				const { queue, deps } = setup({ statuses: {
					1: status(1, { name: 'chair.obj', companions: 'none' }),
					2: status(2, { name: 'house.scad', companions: 'folder' }),
				} })
				deps.load.mockImplementation(async (id) => (id === 1 ? without('wood.png')() : { mainFile: fakeFile(MB) }))
				deps.render.mockRejectedValueOnce(new ThumbnailIncompleteError('Missing files', ['../doors.scad']))
				queue.setFolder('/models', [1, 2], new Set())
				await queue.idle()
				expect(deps.skips.markSkipped.mock.calls).toEqual([[1, 'etag-1'], [2, 'etag-2']])

				queue.filesChanged(new Map([[8, 'e8']]), new Set(['wood.png', 'doors.scad']))
				queue.setFolder('/models', [1, 2], new Set())
				await queue.idle()
				expect(loadedIds(deps.load)).toEqual([1, 2])
			})

			describe('of an OpenSCAD design, which only drawing it tells', () => {
				const lacking = (...names) => async () => {
					throw new ThumbnailIncompleteError(`Missing files: ${names.join(', ')}`, names)
				}

				it('three in a row are skipped for a while, and the next model gets its thumbnail', async () => {
					const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 3: status(3), 4: status(4) } })
					deps.render
						.mockImplementationOnce(lacking('x1.scad'))
						.mockImplementationOnce(lacking('x2.scad'))
						.mockImplementationOnce(lacking('x3.scad'))

					queue.setFolder('/models', [1, 2, 3, 4], new Set())
					await queue.idle()

					expect(deps.skips.markSkipped.mock.calls).toEqual([1, 2, 3].map((id) => [id, `etag-${id}`, { temporary: true }]))
					expect(deps.api.uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([4])
				})

				it('it is tried again once all the files it lacked are there', async () => {
					const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'box.scad' }) } })
					deps.render.mockImplementationOnce(lacking('lib/Part.scad', 'logo.svg'))
					queue.setFolder('/models', [1], new Set())
					await queue.idle()

					queue.filesChanged(new Map([[8, 'e8']]), new Set(['part.scad']))
					queue.setFolder('/models', [1], new Set())
					await queue.idle()
					expect(loadedIds(deps.load)).toEqual([1])

					queue.filesChanged(new Map([[9, 'e9']]), new Set(['logo.svg']))
					queue.setFolder('/models', [1], new Set())
					await queue.idle()
					expect(loadedIds(deps.load)).toEqual([1, 1])
					expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
				})

				it('a file that arrived while it was being drawn is not waited for again', async () => {
					const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'box.scad' }) } })
					deps.render.mockImplementationOnce(async () => {
						queue.filesChanged(new Map([[8, 'e8']]), new Set(['part.scad']))
						queue.setFolder('/models', [1, 8], new Set())
						return lacking('part.scad')()
					})

					queue.setFolder('/models', [1], new Set())
					await queue.idle()

					expect(loadedIds(deps.load)).toEqual([1, 1])
					expect(deps.skips.markSkipped).not.toHaveBeenCalled()
					expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
				})

				it('a design replaced together with the file it lacked is drawn once more, not twice', async () => {
					const { queue, deps, table } = setup({ statuses: { 1: status(1, { name: 'box.scad' }) } })
					deps.render.mockImplementationOnce(async () => {
						table.set(1, status(1, { name: 'box.scad', etag: 'new' }))
						queue.filesChanged(new Map([[8, 'e8'], [1, 'new']]), new Set(['part.scad', 'box.scad']))
						queue.setFolder('/models', [1, 8], new Set())
						return lacking('part.scad')()
					})

					queue.setFolder('/models', [1], new Set())
					await queue.idle()

					expect(loadedIds(deps.load)).toEqual([1, 1])
					expect(deps.api.uploadThumbnail.mock.calls).toEqual([[1, 'new', PNG]])
				})
			})
		})

		it('a glTF whose .bin did not fit takes the budget path: no worker, no skip, no breaker count', async () => {
			const statuses = {
				1: status(1, { name: 'a.ply' }),
				2: status(2, { name: 'b.ply' }),
				3: status(3, { name: 'scene.gltf' }),
				9: status(9, { name: 'part.stl' }),
			}
			const { queue, deps } = setup({ settings: { folderBudgetMB: 100 }, statuses })
			// What the worker would do with a glTF handed over without its buffer
			deps.render.mockImplementation(async (job) => {
				if (job.extension === 'gltf' && job.additionalFiles.length === 0) {
					throw new Error('THREE.GLTFLoader: Failed to load buffer "scene.bin".')
				}
				if (job.extension === 'ply') {
					throw new Error('Invalid PLY file')
				}
				return PNG
			})
			deps.load.mockImplementation(async (id) => (id === 3
				? { mainFile: fakeFile(MB, 'scene.gltf'), dependencies: [], missingFiles: ['scene.bin'], budgetReached: true, bytesNeeded: 60 * MB }
				: { mainFile: fakeFile(MB), dependencies: [], missingFiles: [], budgetReached: false }))

			queue.setFolder('/models', [1, 2, 3], new Set())
			await queue.idle()

			expect(deps.render.mock.calls.map(([job]) => job.extension)).toEqual(['ply', 'ply'])
			expect(deps.skips.markSkipped.mock.calls).toEqual([[1, 'etag-1'], [2, 'etag-2']])

			// Two parse failures so far; had the glTF counted as a third, the breaker would
			// have stopped the page and this folder would get nothing
			queue.setFolder('/other', [9], new Set())
			await queue.idle()
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(9, 'etag-9', PNG)
		})

		it('an FBX that declares no textures at all is rendered as it is', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1, { name: 'robot.fbx' }) } })
			deps.load.mockImplementationOnce(async () => ({
				mainFile: fakeFile(MB, 'robot.fbx'),
				dependencies: [],
				missingFiles: [],
				budgetReached: false,
			}))

			queue.setFolder('/models', [1], new Set())
			await queue.idle()

			expect(deps.render.mock.calls[0][0]).toMatchObject({ extension: 'fbx', additionalFiles: [] })
			expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})
	})

	describe('capability probe', () => {
		it('a failed probe skips nothing and stops the page before any download', async () => {
			const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2), 9: status(9) } })
			deps.probe = jest.fn(async () => false)
			const probed = createBackgroundQueue(deps)

			probed.setFolder('/models', [1, 2], new Set())
			await probed.idle()
			probed.setFolder('/other', [9], new Set())
			await probed.idle()

			expect(deps.probe).toHaveBeenCalledTimes(1)
			expect(deps.probe).toHaveBeenCalledWith({ timeoutMs: 60000 })
			expect(deps.load).not.toHaveBeenCalled()
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
			// The status is only a question to the server, not a download
			expect(deps.api.fetchStatus).toHaveBeenCalledTimes(1)
			queue.stop()
		})

		it('a probe that throws counts as failed', async () => {
			const { deps } = setup({ statuses: { 1: status(1) } })
			deps.probe = jest.fn(async () => {
				throw new Error('Worker blocked by CSP')
			})
			const probed = createBackgroundQueue(deps)

			probed.setFolder('/models', [1], new Set())
			await probed.idle()

			expect(deps.load).not.toHaveBeenCalled()
			expect(deps.skips.markSkipped).not.toHaveBeenCalled()
		})

		it('probes once per page, before the first download, and only when there is one', async () => {
			const { deps } = setup({ statuses: { 1: status(1, { hasThumbnail: true }), 2: status(2), 3: status(3) } })
			deps.probe = jest.fn(async () => true)
			const probed = createBackgroundQueue(deps)

			probed.setFolder('/done', [1], new Set())
			await probed.idle()
			expect(deps.probe).not.toHaveBeenCalled()

			probed.setFolder('/a', [2], new Set())
			await probed.idle()
			probed.setFolder('/b', [3], new Set())
			await probed.idle()

			expect(deps.probe).toHaveBeenCalledTimes(1)
			expect(deps.probe.mock.invocationCallOrder[0]).toBeLessThan(deps.load.mock.invocationCallOrder[0])
			expect(loadedIds(deps.load)).toEqual([2, 3])
		})
	})
})

describe('createBackgroundQueue measuring the models it renders', () => {
	const STATS = { v: 1, kind: 'mesh', size: [1, 2, 3] }

	/** A render that reports what the worker measured, as workerRenderer's renderInWorker does. */
	const measuringRender = (stats) => async (job) => {
		if (job.measure) {
			job.onStats(stats)
		}
		return PNG
	}

	it('asks the worker to measure a version that was not measured, and stores the numbers under the version the download started from', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1, { hasStats: false }) } })
		deps.render.mockImplementation(measuringRender(STATS))

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.render.mock.calls[0][0]).toMatchObject({ name: 'model-1.glb', measure: true })
		expect(deps.api.uploadThumbnail).toHaveBeenCalledWith(1, 'etag-1', PNG)
		expect(deps.api.uploadModelStats).toHaveBeenCalledWith(1, 'etag-1', STATS)
	})

	it('does not measure a version that already has its numbers', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1, { hasStats: true }) } })
		deps.render.mockImplementation(measuringRender(STATS))

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.render.mock.calls[0][0].measure).toBe(false)
		expect(deps.api.uploadModelStats).not.toHaveBeenCalled()
	})

	it('measures when the server does not say (one that predates the numbers)', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1) } })

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.render.mock.calls[0][0].measure).toBe(true)
	})

	it('stores nothing when the model could not be measured', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1) } })
		deps.render.mockImplementation(measuringRender(null))

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.api.uploadThumbnail).toHaveBeenCalled()
		expect(deps.api.uploadModelStats).not.toHaveBeenCalled()
	})

	it('keeps the thumbnail when storing the numbers fails', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1), 2: status(2) } })
		deps.render.mockImplementation(measuringRender(STATS))
		deps.api.uploadModelStats.mockRejectedValueOnce(new Error('offline'))

		queue.setFolder('/models', [1, 2], new Set())
		await queue.idle()

		expect(deps.onThumbnail).toHaveBeenCalledTimes(2)
		expect(deps.api.uploadModelStats).toHaveBeenCalledTimes(2)
	})

	it('stores the numbers when the thumbnail was not stored: another browser made it', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1) } })
		deps.render.mockImplementation(measuringRender(STATS))
		deps.api.uploadThumbnail.mockResolvedValue('exists')

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.api.uploadModelStats).toHaveBeenCalledWith(1, 'etag-1', STATS)
	})

	it('measures nothing when the queue has no way to store numbers', async () => {
		const { queue, deps } = setup({ statuses: { 1: status(1) } })
		delete deps.api.uploadModelStats
		deps.render.mockImplementation(measuringRender(STATS))

		queue.setFolder('/models', [1], new Set())
		await queue.idle()

		expect(deps.onThumbnail).toHaveBeenCalledTimes(1)
	})

	it('does not store numbers for a folder the user has left', async () => {
		const render = deferred()
		const { queue, deps } = setup({ statuses: { 1: status(1) } })
		deps.render.mockImplementation(async (job) => {
			const png = await render.promise
			job.onStats(STATS)
			return png
		})

		queue.setFolder('/models', [1], new Set())
		await flush()
		queue.setFolder('/elsewhere', [], new Set())
		render.resolve(PNG)
		await queue.idle()

		expect(deps.api.uploadModelStats).not.toHaveBeenCalled()
	})
})
