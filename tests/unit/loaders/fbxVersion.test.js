/**
 * How the FBX loader tells what kind of file it has. Only the start of the file says so:
 * the whole of a 200 MB one, turned into a string a character at a time, crashed the tab.
 */
import * as THREE from 'three'
import FbxLoader from '../../../src/loaders/types/fbx.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/**
 * @param {number} version - As the file says it, 7400 for 7.4
 * @param {number} size - Bytes in the file
 * @return {ArrayBuffer} A binary FBX: its header, and the words an ASCII one is known by
 */
function binaryFbx(version, size = 4096) {
	const bytes = new Uint8Array(size)
	bytes.set(new TextEncoder().encode('Kaydara FBX Binary  \0'))
	bytes[21] = 0x1A
	new DataView(bytes.buffer).setUint32(23, version, true)
	// The version is also a node of the header, by the name an ASCII file gives it
	bytes.set(new TextEncoder().encode('FBXHeaderExtension FBXVersion'), 40)
	return bytes.buffer
}

const ascii = (text) => {
	const encoded = new TextEncoder().encode(text)
	return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength)
}

describe('an FBX file\'s version', () => {
	let loader

	beforeEach(() => {
		loader = new FbxLoader()
		loader.loadFbxStandard = jest.fn().mockResolvedValue({})
	})

	it('is read from the start of a large file, not by turning all of it into text', async () => {
		const fromCharCode = jest.spyOn(String, 'fromCharCode')
		const buffer = binaryFbx(7400, 2 * 1024 * 1024)

		await loader.loadModel(buffer, { THREE })

		expect(fromCharCode.mock.calls.length).toBeLessThan(100)
		expect(loader.loadFbxStandard).toHaveBeenCalledWith(buffer, expect.anything())
		fromCharCode.mockRestore()
	})

	it('hands an ASCII 6.1 file on as 7.0, with the rest of it as it was', async () => {
		const text = '; FBX 6.1.0 project file\nFBXHeaderExtension:  {\n\tFBXVersion: 6100\n}\n; Müller 椅子\n'

		await loader.loadModel(ascii(text), { THREE })

		const [patched] = loader.loadFbxStandard.mock.calls[0]
		expect(new TextDecoder().decode(patched)).toBe(text.replace('6100', '7000'))
	})

	it('leaves an ASCII 7.4 file as it is', async () => {
		const buffer = ascii('; FBX 7.4.0 project file\nFBXHeaderExtension:  {\n\tFBXVersion: 7400\n}\n')

		await loader.loadModel(buffer, { THREE })

		expect(loader.loadFbxStandard.mock.calls[0][0]).toBe(buffer)
	})
})

it('a binary FBX 6.1 still says which versions open', async () => {
	await expect(new FbxLoader().loadModel(binaryFbx(6100), { THREE }))
		.rejects.toThrow(/in a version the viewer can't open/)
})
