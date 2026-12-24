/**
 * What the background thumbnail worker answers for a file it can't draw, with the real
 * loaders: the host counts some failures as the browser's and stops the page after three.
 */
import { createBackgroundQueue } from '../../../src/thumbnails/backgroundQueue.js'
import { renderInWorker } from '../../../src/thumbnails/workerRenderer.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))
jest.mock('../../../src/thumbnails/createThumbnailWorker.js', () => ({
	createThumbnailWorker: () => new global.Worker('thumbnail.worker.js', { type: 'module' }),
}))
jest.mock('../../../src/thumbnails/renderThumbnail.js', () => ({
	...jest.requireActual('../../../src/thumbnails/renderThumbnail.js'),
	renderThumbnail: jest.fn(async () => ({ type: 'image/png', size: 4 })),
}))

const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a2146\nsize 12345\n'
const TRIANGLE = 'OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n'

const bytes = (text) => new TextEncoder().encode(text).buffer

const original = { postMessage: self.postMessage, Worker: global.Worker, OffscreenCanvas: global.OffscreenCanvas }

beforeAll(async () => {
	global.OffscreenCanvas = class {}
	// The worker's half of the channel is the test's own global
	await import('../../../src/thumbnails/thumbnail.worker.js')
})

afterAll(() => {
	Object.assign(global, original)
	self.onmessage = null
})

/**
 * @param {string} extension - The file's extension
 * @param {string} text - Its content
 * @return {Promise<object>} What the worker posts
 */
async function answer(extension, text) {
	self.postMessage = jest.fn()
	await self.onmessage({ data: { extension, buffer: bytes(text), name: `model.${extension}` } })
	return self.postMessage.mock.calls[0][0]
}

describe('the worker\'s answer for a file that can\'t be drawn', () => {
	it.each([
		['off', 'OFF\n0 0 0\n'],
		['obj', '# only a comment\n'],
		['gcode', '; nothing but a comment\n'],
	])('an empty %s is told apart from one that failed', async (extension, text) => {
		expect(await answer(extension, text)).toMatchObject({ ok: false, empty: true })
	})

	it('a damaged file is told apart from a failure of the browser', async () => {
		// Cut off before its last corner
		const message = await answer('off', 'OFF\n3 1 0\n0 0 0\n1 0 0\n')

		expect(message).toMatchObject({ ok: false, unreadable: true })
		expect(message.empty).toBeUndefined()
	})

	it('a model that is more than the browser can hold is reported as too large', async () => {
		const { default: OffLoader } = await import('../../../src/loaders/types/off.js')
		const { tooLarge } = await import('../../../src/utils/error-handler.js')
		const load = jest.spyOn(OffLoader.prototype, 'loadModel').mockRejectedValueOnce(tooLarge(new RangeError('Array buffer allocation failed')))

		expect(await answer('off', TRIANGLE)).toMatchObject({ ok: false, tooLarge: true })
		load.mockRestore()
	})

	it('a design whose included files are not there says which', async () => {
		const { default: ScadLoader } = await import('../../../src/loaders/types/scad.js')
		const load = jest.spyOn(ScadLoader.prototype, 'loadModel').mockRejectedValueOnce(Object.assign(new Error('Missing files: part.scad'), { missingFiles: ['part.scad'] }))

		expect(await answer('scad', 'include <part.scad>\npart();')).toMatchObject({ ok: false, missingFiles: ['part.scad'] })
		load.mockRestore()
	})

	it('an error no loader worded stays a plain failure', async () => {
		const { default: OffLoader } = await import('../../../src/loaders/types/off.js')
		const load = jest.spyOn(OffLoader.prototype, 'loadModel').mockRejectedValueOnce(new Error('WebAssembly is blocked'))

		const message = await answer('off', TRIANGLE)
		expect(message).toMatchObject({ ok: false, stage: 'load' })
		expect(message.empty ?? message.unreadable ?? message.tooLarge).toBeUndefined()
		load.mockRestore()
	})
})

describe('a folder of files with nothing to draw', () => {
	it.each([
		['empty models', 'off', 'OFF\n0 0 0\n'],
		['Git LFS pointers', 'stl', LFS_POINTER],
		['Git LFS pointers named .glb', 'glb', LFS_POINTER],
	])('three %s in a row are skipped, and the next model gets its thumbnail', async (_what, extension, text) => {
		// Each job's worker is the module above, answering the host that started it
		global.Worker = class {

			postMessage(data) {
				self.postMessage = (message) => this.onmessage?.({ data: message })
				self.onmessage({ data })
			}

			terminate() {}

		}
		const contents = { 1: text, 2: text, 3: text, 4: TRIANGLE }
		const nameOf = (id) => (id === 4 ? 'good.off' : `m${id}.${extension}`)
		const uploadThumbnail = jest.fn(async () => 'stored')
		const markSkipped = jest.fn()
		const queue = createBackgroundQueue({
			settings: { maxFileSizeMB: 50, timeoutSeconds: 30, folderBudgetMB: 500 },
			api: {
				fetchStatus: async (ids) => new Map(ids.map((id) => [id, { name: nameOf(id), dir: '/', size: 100, etag: `e${id}`, canEdit: true, hasThumbnail: false }])),
				uploadThumbnail,
			},
			load: async (id) => ({ mainFile: { size: 100, arrayBuffer: async () => bytes(contents[id]) } }),
			render: renderInWorker,
			skips: { isSkipped: () => false, markSkipped },
			env: { isPaused: () => false, onResume: () => {}, whenIdle: async () => {} },
		})

		queue.setFolder('/', [1, 2, 3, 4])
		await queue.idle()

		expect(markSkipped.mock.calls.map(([id]) => id)).toEqual([1, 2, 3])
		expect(uploadThumbnail.mock.calls.map(([id]) => id)).toEqual([4])
	})
})
