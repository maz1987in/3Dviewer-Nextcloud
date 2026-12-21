/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * In the Files viewer modal, where blob: URLs are refused, a GLB's embedded images are handed
 * to three as data: URIs. Its binary chunk stays bytes: a 160 MB file written out as base64
 * text was more than Firefox would allocate (#466).
 */

import { GltfLoader } from '../../../src/loaders/types/gltf.js'
import { ERROR_TYPES } from '../../../src/utils/error-handler.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/** A 1×1 PNG */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const pad = (length) => (4 - (length % 4)) % 4

/**
 * @param {object} json - The glTF
 * @param {Uint8Array} bin - The binary chunk, a multiple of 4 bytes long
 * @return {ArrayBuffer} The GLB
 */
function glb(json, bin) {
	const text = new TextEncoder().encode(JSON.stringify(json))
	const jsonLength = text.length + pad(text.length)
	const total = 12 + 8 + jsonLength + 8 + bin.length
	const bytes = new Uint8Array(total)
	const view = new DataView(bytes.buffer)
	view.setUint32(0, 0x46546C67, true)
	view.setUint32(4, 2, true)
	view.setUint32(8, total, true)
	view.setUint32(12, jsonLength, true)
	view.setUint32(16, 0x4E4F534A, true)
	bytes.fill(0x20, 20, 20 + jsonLength)
	bytes.set(text, 20)
	view.setUint32(20 + jsonLength, bin.length, true)
	view.setUint32(24 + jsonLength, 0x004E4942, true)
	bytes.set(bin, 28 + jsonLength)
	return bytes.buffer
}

/**
 * @param {ArrayBuffer} buffer - A GLB
 * @return {{ version: number, total: number, json: object, bin: Uint8Array }} Its parts
 */
function chunksOf(buffer) {
	const view = new DataView(buffer)
	const jsonLength = view.getUint32(12, true)
	const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)))
	const binLength = view.getUint32(20 + jsonLength, true)
	return {
		magic: view.getUint32(0, true),
		version: view.getUint32(4, true),
		total: view.getUint32(8, true),
		jsonType: view.getUint32(16, true),
		binType: view.getUint32(24 + jsonLength, true),
		json,
		bin: new Uint8Array(buffer, 28 + jsonLength, binLength),
	}
}

/** A triangle's positions, then the PNG, as one binary chunk */
function triangleWithTexture() {
	const positions = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)
	const bin = new Uint8Array(positions.length + PNG.length + pad(PNG.length))
	bin.set(positions, 0)
	bin.set(PNG, positions.length)
	const json = {
		asset: { version: '2.0' },
		buffers: [{ byteLength: bin.length }],
		bufferViews: [
			{ buffer: 0, byteOffset: 0, byteLength: positions.length },
			{ buffer: 0, byteOffset: positions.length, byteLength: PNG.length },
		],
		accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
		images: [{ bufferView: 1, mimeType: 'image/png' }],
		textures: [{ source: 0 }],
		materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
		nodes: [{ mesh: 0 }],
		scenes: [{ nodes: [0] }],
		scene: 0,
	}
	return { json, bin }
}

describe('a GLB opened in the viewer modal', () => {
	afterEach(() => {
		jest.restoreAllMocks()
	})

	it('has its embedded images as data: URIs, and its binary chunk as the same bytes', () => {
		const { json, bin } = triangleWithTexture()

		const out = chunksOf(new GltfLoader().embedGlbImages(glb(json, bin)))

		expect(out).toMatchObject({ magic: 0x46546C67, version: 2, jsonType: 0x4E4F534A, binType: 0x004E4942 })
		expect(out.total).toBe(new DataView(new GltfLoader().embedGlbImages(glb(json, bin))).byteLength)
		expect(out.json.images).toEqual([{ uri: `data:image/png;base64,${PNG.toString('base64')}` }])
		expect(out.json.buffers).toEqual(json.buffers)
		expect(out.json.bufferViews).toEqual(json.bufferViews)
		expect(Array.from(out.bin)).toEqual(Array.from(bin))
	})

	it('writes only its images out as base64, never its binary chunk', () => {
		const { json, bin } = triangleWithTexture()
		const encode = jest.spyOn(globalThis, 'btoa')

		new GltfLoader().embedGlbImages(glb(json, bin))

		expect(encode.mock.calls.reduce((sum, [text]) => sum + text.length, 0)).toBe(PNG.length)
	})

	it('without embedded images is handed over as it is', () => {
		const { json, bin } = triangleWithTexture()
		delete json.images
		delete json.textures
		delete json.materials
		delete json.meshes[0].primitives[0].material
		const file = glb(json, bin)

		expect(new GltfLoader().embedGlbImages(file)).toBe(file)
	})

	it('leaves an image held in another buffer to three, not read from its own binary chunk', () => {
		const { json, bin } = triangleWithTexture()
		json.buffers.push({ byteLength: PNG.length, uri: 'textures.bin' })
		json.bufferViews.push({ buffer: 1, byteOffset: 0, byteLength: PNG.length })
		json.images.push({ bufferView: 2, mimeType: 'image/png' })

		const out = chunksOf(new GltfLoader().embedGlbImages(glb(json, bin)))

		expect(out.json.images).toEqual([{ uri: `data:image/png;base64,${PNG.toString('base64')}` }, { bufferView: 2, mimeType: 'image/png' }])
	})

	it.each([
		['a glTF 1.0 GLB, whose content is not JSON-chunked', 1],
		['a GLB of a version not yet made', 3],
	])('%s is handed over as it is, for the loader to say what it is', (_kind, version) => {
		const { json, bin } = triangleWithTexture()
		const file = glb(json, bin)
		new DataView(file).setUint32(4, version, true)

		expect(new GltfLoader().embedGlbImages(file)).toBe(file)
	})

	it('a .glb that is JSON text is handed over as it is', () => {
		const file = new TextEncoder().encode('{"asset":{"version":"2.0"},"scenes":[]}').buffer

		expect(new GltfLoader().embedGlbImages(file)).toBe(file)
	})

	it('that cannot be read says so', () => {
		const bytes = new Uint8Array(glb({ asset: { version: '2.0' } }, new Uint8Array(0)))
		bytes.fill(0x7B, 20, 24)

		expect(() => new GltfLoader().embedGlbImages(bytes.buffer)).toThrow(expect.objectContaining({ type: ERROR_TYPES.PARSING }))
	})
})
