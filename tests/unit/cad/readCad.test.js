/**
 * Reading a CAD file in its own worker: Cancel loading ends the worker, the file opens on
 * the page where no worker will start, and a file that can't be read is not read twice.
 */
import { createCadWorker } from '../../../src/cad/createCadWorker.js'
import { withCadReader } from '../../../src/cad/readCad.js'
import { getOcct } from '../../../src/loaders/occt-runtime.js'
import { createThumbnailWorker } from '../../../src/thumbnails/createThumbnailWorker.js'

jest.mock('../../../src/cad/createCadWorker.js', () => ({ createCadWorker: jest.fn() }))
jest.mock('../../../src/thumbnails/createThumbnailWorker.js', () => ({ createThumbnailWorker: jest.fn() }))
jest.mock('../../../src/loaders/occt-runtime.js', () => ({ getOcct: jest.fn() }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const JOB = { format: 'brep', bytes: new Uint8Array([1, 2, 3]) }
const RESULT = { success: true, root: null, meshes: [] }

/** A worker double: `answer` gives its reply to each message, or none */
function fakeWorker(answer) {
	const worker = {
		posted: [],
		terminate: jest.fn(),
		postMessage(message) {
			this.posted.push(message)
			const data = answer(message)
			if (data) {
				queueMicrotask(() => this.onmessage?.({ data }))
			}
		},
	}
	createCadWorker.mockReturnValue(worker)
	return worker
}

/** Lets everything already settled run on */
const settled = () => new Promise((resolve) => { setTimeout(resolve) })

const onPage = jest.fn(() => RESULT)

beforeEach(() => {
	createCadWorker.mockReset()
	onPage.mockClear()
	getOcct.mockReset()
	getOcct.mockResolvedValue({ ReadBrepFile: onPage })
	globalThis.Worker = class {}
})

afterEach(() => {
	delete globalThis.Worker
})

test('one worker reads every job of a file, and is ended after the last', async () => {
	const worker = fakeWorker((message) => (message.open ? { result: null } : { result: message.job.format }))

	const read = await withCadReader('occt', {}, async (reader) => [await reader(JOB), await reader({ ...JOB, format: 'step' })])

	expect(read).toEqual(['brep', 'step'])
	expect(createCadWorker).toHaveBeenCalledTimes(1)
	expect(worker.posted[0]).toEqual({ open: 'occt', appWebRoot: expect.any(String) })
	expect(worker.posted).toHaveLength(3)
	expect(worker.terminate).toHaveBeenCalled()
	expect(getOcct).not.toHaveBeenCalled()
})

test('an IFC file is read by the thumbnail worker\'s script, which has web-ifc', async () => {
	const worker = fakeWorker((message) => ({ result: message.open ? null : 'shapes' }))
	createThumbnailWorker.mockReturnValue(worker)

	await expect(withCadReader('ifc', {}, (read) => read({ bytes: JOB.bytes }))).resolves.toBe('shapes')

	expect(worker.posted[0]).toEqual({ open: 'ifc', appWebRoot: expect.any(String) })
	expect(worker.terminate).toHaveBeenCalled()
	expect(createCadWorker).not.toHaveBeenCalled()
})

test('abort ends the worker in the middle of a file, and nothing is read on the page', async () => {
	const worker = fakeWorker((message) => (message.open ? { result: null } : null))
	const controller = new AbortController()

	const reading = withCadReader('occt', { signal: controller.signal }, (read) => read(JOB))
	reading.catch(() => {})
	await settled()
	expect(worker.posted).toHaveLength(2)
	expect(worker.terminate).not.toHaveBeenCalled()
	controller.abort()

	// At the abort, not when the read would have ended
	expect(worker.terminate).toHaveBeenCalled()
	await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
	expect(getOcct).not.toHaveBeenCalled()
})

test('abort while the worker is still starting does not read the file on the page instead', async () => {
	const worker = fakeWorker(() => null)
	const controller = new AbortController()

	const reading = withCadReader('occt', { signal: controller.signal }, (read) => read(JOB))
	reading.catch(() => {})
	await settled()
	controller.abort()

	await expect(reading).rejects.toMatchObject({ name: 'AbortError' })
	expect(worker.terminate).toHaveBeenCalled()
	expect(getOcct).not.toHaveBeenCalled()
})

test('a load cancelled before its first read starts no worker', async () => {
	const controller = new AbortController()
	controller.abort()

	await expect(withCadReader('occt', { signal: controller.signal }, (read) => read(JOB))).rejects.toMatchObject({ name: 'AbortError' })
	expect(createCadWorker).not.toHaveBeenCalled()
	expect(getOcct).not.toHaveBeenCalled()
})

describe('the file is read on the page', () => {
	const read = () => withCadReader('occt', {}, (reader) => reader(JOB))

	afterEach(() => {
		expect(onPage).toHaveBeenCalledTimes(1)
	})

	test('where there are no workers', async () => {
		delete globalThis.Worker
		await expect(read()).resolves.toMatchObject({ success: true })
		expect(createCadWorker).not.toHaveBeenCalled()
	})

	test('when the page may start none', async () => {
		createCadWorker.mockImplementation(() => { throw new Error('refused by the policy') })
		await expect(read()).resolves.toMatchObject({ success: true })
	})

	test('when its script will not load', async () => {
		const worker = fakeWorker(() => null)
		worker.postMessage = function() {
			queueMicrotask(() => this.onerror({ message: '' }))
		}
		await expect(read()).resolves.toMatchObject({ success: true })
		expect(worker.terminate).toHaveBeenCalled()
	})

	test('when its engine will not start', async () => {
		const worker = fakeWorker(() => ({ error: { name: 'Error', message: 'no wasm' } }))
		await expect(read()).resolves.toMatchObject({ success: true })
		expect(worker.terminate).toHaveBeenCalled()
	})

	test('when the caller is a worker already', async () => {
		await expect(withCadReader('occt', { inline: true }, (reader) => reader(JOB))).resolves.toMatchObject({ success: true })
		expect(createCadWorker).not.toHaveBeenCalled()
	})
})

test('what a worker fails to read is not read again on the page', async () => {
	const worker = fakeWorker((message) => (message.open ? { result: null } : { error: { name: 'RuntimeError', message: 'memory access out of bounds' } }))

	await expect(withCadReader('occt', {}, (read) => read(JOB))).rejects.toMatchObject({ name: 'RuntimeError', message: 'memory access out of bounds' })
	expect(onPage).not.toHaveBeenCalled()
	expect(worker.terminate).toHaveBeenCalled()
})

test('a worker that stops while it reads fails the read', async () => {
	const worker = fakeWorker((message) => (message.open ? { result: null } : null))
	const reading = withCadReader('occt', {}, (read) => read(JOB))
	reading.catch(() => {})
	await settled()
	worker.onerror({ message: 'stopped' })

	await expect(reading).rejects.toThrow('stopped')
	expect(onPage).not.toHaveBeenCalled()
})
