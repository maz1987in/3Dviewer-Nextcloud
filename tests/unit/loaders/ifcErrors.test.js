/**
 * @jest-environment jsdom
 *
 * What opening an IFC file ends with when it does not open: a damaged file says so, and
 * neither a cancelled read nor a web-ifc that would not start is blamed on the file.
 */
import IfcLoader from '../../../src/loaders/types/ifc.js'
import { createIfcApi } from '../../../src/loaders/ifcRuntime.js'
import { createThumbnailWorker } from '../../../src/thumbnails/createThumbnailWorker.js'
import { ERROR_TYPES } from '../../../src/utils/error-handler.js'

jest.mock('../../../src/loaders/ifcRuntime.js', () => ({ createIfcApi: jest.fn() }))
jest.mock('../../../src/thumbnails/createThumbnailWorker.js', () => ({ createThumbnailWorker: jest.fn() }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/**
 * @param {AbortController} [abortController] - Cancel loading
 * @return {Promise<Error>} What loading a file rejects with
 */
const failure = (abortController) => new IfcLoader().loadModel(new ArrayBuffer(8), { abortController })
	.then(() => { throw new Error('it loaded') }, (error) => error)

const api = (more) => ({ OpenModel: () => 0, CloseModel: jest.fn(), StreamAllMeshes: () => {}, ...more })

afterEach(() => {
	delete globalThis.Worker
})

it.each([
	['opening it fails', { OpenModel: () => { throw new TypeError('Cannot read properties of undefined') } }],
	['its shapes can\'t be made', { StreamAllMeshes: () => { throw new Error('Passing a number "-1" from JS side to C/C++ side') } }],
])('says the file could not be read when %s', async (_when, more) => {
	createIfcApi.mockResolvedValue(api(more))
	const error = await failure()

	expect(error).toMatchObject({ type: ERROR_TYPES.PARSING, message: 'This IFC file couldn\'t be read. It may be damaged or incomplete.' })
	expect(error.cause).toBeDefined()
})

it('says a file is too large when web-ifc ran out of memory', async () => {
	createIfcApi.mockResolvedValue(api({ OpenModel: () => { throw new RangeError('Array buffer allocation failed') } }))

	expect(await failure()).toMatchObject({ type: ERROR_TYPES.MEMORY })
})

it('keeps a web-ifc that did not start as it is', async () => {
	const blocked = new Error('WebAssembly is blocked')
	createIfcApi.mockRejectedValue(blocked)

	expect(await failure()).toBe(blocked)
})

it('ends a cancelled read as cancelled', async () => {
	globalThis.Worker = class {}
	const controller = new AbortController()
	createThumbnailWorker.mockReturnValue({
		terminate: jest.fn(),
		postMessage(message) {
			if (message.open) {
				queueMicrotask(() => this.onmessage({ data: { result: null } }))
			} else {
				queueMicrotask(() => controller.abort())
			}
		},
	})

	expect(await failure(controller)).toMatchObject({ name: 'AbortError' })
})
