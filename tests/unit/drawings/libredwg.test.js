/**
 * @jest-environment node
 */
/**
 * Loading LibreDWG: its WebAssembly is fetched and compiled once, and each file gets an
 * instance of its own, with memory of its own that goes when the file is done. A WASM that
 * can't be fetched is said in the words the thumbnail worker knows a download failure by.
 * The glue is a stand-in that calls `instantiateWasm` as emscripten's does.
 */
import createModule from '@mlightcad/libredwg-web/wasm/libredwg-web.js'
import { dwgToDxf } from '../../../src/drawings/libredwg.js'

jest.mock('@mlightcad/libredwg-web/wasm/libredwg-web.js', () => ({ __esModule: true, default: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/appAssetPath.js', () => ({ appAssetPath: (dir, name) => `/apps/threedviewer/${dir}/${name}` }))

const DXF = new TextEncoder().encode('0\nEOF\n')
const COMPILED = { compiled: true }

/** The module a stand-in glue resolves with, once its instance is made. */
function fakeModule() {
	const files = new Map()
	return {
		FS: {
			writeFile: (name, bytes) => files.set(name, bytes),
			readFile: (name) => files.get(name),
			unlink: (name) => files.delete(name),
			analyzePath: (name) => ({ exists: files.has(name) }),
		},
		dwg_write_dxf: (input, output) => {
			files.set(output, DXF)
			return 0
		},
	}
}

const response = (status, type = 'application/wasm') => ({
	ok: status === 200,
	status,
	headers: { get: (name) => (name.toLowerCase() === 'content-type' ? type : null) },
	arrayBuffer: async () => new ArrayBuffer(8),
})

beforeEach(() => {
	createModule.mockReset()
	createModule.mockImplementation((options) => new Promise((resolve) => {
		options.instantiateWasm({ imports: true }, (instance) => resolve({ ...fakeModule(), instance }))
	}))
	globalThis.fetch = jest.fn(async () => response(200))
	jest.spyOn(WebAssembly, 'compileStreaming').mockImplementation(async () => COMPILED)
	jest.spyOn(WebAssembly, 'compile').mockImplementation(async () => COMPILED)
	jest.spyOn(WebAssembly, 'instantiate').mockImplementation(async (module, imports) => ({ module, imports }))
})
afterEach(() => {
	jest.restoreAllMocks()
	delete globalThis.fetch
})

// One module for the whole file, so the compiled WebAssembly is shared by the tests in order
test('a WASM that can\'t be fetched says so in a download failure\'s words, and is fetched again next time', async () => {
	globalThis.fetch = jest.fn(async () => response(404))

	const error = await dwgToDxf(new ArrayBuffer(4)).catch((e) => e)

	expect(error).toBeInstanceOf(TypeError)
	expect(error.message).toBe('Failed to fetch /apps/threedviewer/libredwg/libredwg-web.wasm (404)')
	globalThis.fetch = jest.fn(async () => response(200))
	await expect(dwgToDxf(new ArrayBuffer(4))).resolves.toEqual(DXF)
	expect(fetch).toHaveBeenCalledTimes(1)
})

test('compiles it once, and makes each file an instance of its own from it', async () => {
	await dwgToDxf(new ArrayBuffer(4))
	await dwgToDxf(new ArrayBuffer(4))

	expect(fetch).not.toHaveBeenCalled()
	expect(createModule).toHaveBeenCalledTimes(2)
	expect(WebAssembly.instantiate.mock.calls).toEqual([[COMPILED, { imports: true }], [COMPILED, { imports: true }]])
})

test('an instance that can\'t be made fails the file rather than leaving it waiting', async () => {
	WebAssembly.instantiate.mockRejectedValueOnce(new RangeError('WebAssembly.Memory(): could not allocate memory'))

	await expect(dwgToDxf(new ArrayBuffer(4))).rejects.toThrow(/could not allocate memory/)
})

test('served as another type than WebAssembly, it is downloaded once and compiled from its bytes', async () => {
	jest.resetModules()
	const { default: freshGlue } = await import('@mlightcad/libredwg-web/wasm/libredwg-web.js')
	freshGlue.mockImplementation((options) => new Promise((resolve) => {
		options.instantiateWasm({ imports: true }, () => resolve(fakeModule()))
	}))
	const { dwgToDxf: fresh } = await import('../../../src/drawings/libredwg.js')
	globalThis.fetch = jest.fn(async () => response(200, 'application/octet-stream'))

	await expect(fresh(new ArrayBuffer(4))).resolves.toEqual(DXF)

	expect(fetch).toHaveBeenCalledTimes(1)
	expect(WebAssembly.compileStreaming).not.toHaveBeenCalled()
	expect(WebAssembly.compile).toHaveBeenCalledTimes(1)
})
