/**
 * @jest-environment node
 */
/**
 * Turning a DWG into DXF with LibreDWG: what counts as a failure, what is cleaned up, and
 * that a module LibreDWG aborted in is not used again. The module here is a stand-in with
 * the calls the real one has; dwg.test.js runs the real one.
 */
import { dwgConverter } from '../../../src/drawings/dwgConverter.js'

/** A stand-in for LibreDWG's module: an in-memory file system and `dwg_write_dxf`. */
function fakeModule(write) {
	const files = new Map()
	return {
		files,
		FS: {
			writeFile: (name, bytes) => files.set(name, bytes),
			readFile: (name) => files.get(name),
			unlink: (name) => files.delete(name),
			analyzePath: (name) => ({ exists: files.has(name) }),
		},
		dwg_write_dxf: (input, output) => write(files, input, output),
	}
}
const DXF = new TextEncoder().encode('0\nEOF\n')
const writes = (code) => (files, input, output) => {
	files.set(output, DXF)
	return code
}

test('gives the DXF LibreDWG writes, and leaves nothing behind in its file system', async () => {
	const module = fakeModule(writes(0))
	const convert = dwgConverter(async () => module)

	const dxf = await convert(new Uint8Array([1, 2, 3]).buffer)

	expect(new TextDecoder().decode(dxf)).toBe('0\nEOF\n')
	expect(module.files.size).toBe(0)
})

test('reads past what LibreDWG skipped: an error code below the critical ones', async () => {
	// 1 + 4 + 64: a wrong checksum, an unhandled class, a value out of bounds
	const convert = dwgConverter(async () => fakeModule(writes(69)))

	await expect(convert(new ArrayBuffer(4))).resolves.toBeInstanceOf(Uint8Array)
})

test('refuses a file with a critical error, saying which, and cleans up', async () => {
	const module = fakeModule(writes(2048 | 1))
	const convert = dwgConverter(async () => module)

	await expect(convert(new ArrayBuffer(4))).rejects.toThrow(/LibreDWG.*2049/)
	expect(module.files.size).toBe(0)
})

test('says it ran out of memory when LibreDWG did, so the viewer says the model is too large', async () => {
	const convert = dwgConverter(async () => fakeModule(writes(8192)))

	await expect(convert(new ArrayBuffer(4))).rejects.toThrow(/out of memory/)
})

test('refuses a file LibreDWG wrote nothing for', async () => {
	const convert = dwgConverter(async () => fakeModule(() => 0))

	await expect(convert(new ArrayBuffer(4))).rejects.toThrow(/no DXF/)
})

test('makes a new module after LibreDWG aborts in one, and keeps one that works', async () => {
	let aborts = 1
	const create = jest.fn(async () => fakeModule((files, input, output) => {
		if (aborts-- > 0) {
			throw new Error('Aborted(RuntimeError: unreachable)')
		}
		return writes(0)(files, input, output)
	}))
	const convert = dwgConverter(create)

	await expect(convert(new ArrayBuffer(4))).rejects.toThrow(/Aborted/)
	await expect(convert(new ArrayBuffer(4))).resolves.toBeInstanceOf(Uint8Array)
	await expect(convert(new ArrayBuffer(4))).resolves.toBeInstanceOf(Uint8Array)
	expect(create).toHaveBeenCalledTimes(2)
})

test('tries again to make the module after it failed to load', async () => {
	const create = jest.fn()
		.mockRejectedValueOnce(new Error('libredwg-web.wasm: 404'))
		.mockResolvedValue(fakeModule(writes(0)))
	const convert = dwgConverter(create)

	await expect(convert(new ArrayBuffer(4))).rejects.toThrow(/404/)
	await expect(convert(new ArrayBuffer(4))).resolves.toBeInstanceOf(Uint8Array)
})
