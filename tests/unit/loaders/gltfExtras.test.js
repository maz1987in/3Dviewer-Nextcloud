/**
 * @jest-environment node
 */
/**
 * A glTF node's `extras` (where Blender writes an object's custom properties) and its
 * mesh's `extras` are kept for the Parts panel. GLTFLoader merges them into `userData`
 * beside its own keys, so they are read from the parsed JSON instead and recorded per
 * object, by reference, outside `userData`.
 */
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { recordGltfExtras } from '../../../src/loaders/gltfExtras.js'
import { fileProperties } from '../../../src/utils/fileProperties.js'

const TRIANGLE = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)

/**
 * @param {object} json - A glTF document whose buffer 0 is TRIANGLE
 * @return {ArrayBuffer} It as a GLB, the buffer in its BIN chunk: no request is made for it
 */
function glb(json) {
	const pad = (bytes, fill) => Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, fill)])
	const text = pad(Buffer.from(JSON.stringify(json)), 0x20)
	const bin = pad(TRIANGLE, 0)
	const chunk = (type, data) => {
		const header = Buffer.alloc(8)
		header.writeUInt32LE(data.length, 0)
		header.writeUInt32LE(type, 4)
		return Buffer.concat([header, data])
	}
	const body = Buffer.concat([chunk(0x4E4F534A, text), chunk(0x004E4942, bin)])
	const header = Buffer.alloc(12)
	header.writeUInt32LE(0x46546C67, 0)
	header.writeUInt32LE(2, 4)
	header.writeUInt32LE(12 + body.length, 8)
	const file = Buffer.concat([header, body])
	return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
}

/**
 * @param {object[]} nodes - The file's nodes; node 0 holds the others
 * @param {object[]} [meshes] - Fields for its meshes, each one triangle
 * @return {Promise<object>} What GLTFLoader makes of it
 */
function parse(nodes, meshes = [{}]) {
	const json = {
		asset: { version: '2.0' },
		buffers: [{ byteLength: TRIANGLE.length }],
		bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: TRIANGLE.length }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
		meshes: meshes.map((extra) => ({ primitives: [{ attributes: { POSITION: 0 } }], ...extra })),
		nodes,
		scenes: [{ nodes: [0] }],
		scene: 0,
	}
	return new Promise((resolve, reject) => new GLTFLoader().parse(glb(json), '', resolve, reject))
}

test('records a node\'s extras and its mesh\'s, without the morph target names', async () => {
	const gltf = await parse([
		{ name: 'Assembly', children: [1, 2] },
		{ name: 'Bolt', mesh: 0, extras: { partNumber: 'B-12', torque: 4.5 } },
		{ name: 'Nut', mesh: 1 },
	], [
		{ extras: { material: 'steel', targetNames: ['open'] } },
		{},
	])

	recordGltfExtras(gltf)

	const bolt = gltf.scene.getObjectByName('Bolt')
	expect(fileProperties(bolt)).toEqual({ kind: 'gltf', node: { partNumber: 'B-12', torque: 4.5 }, mesh: { material: 'steel' } })
	expect(fileProperties(gltf.scene.getObjectByName('Nut'))).toBeNull()
	expect(fileProperties(gltf.scene.getObjectByName('Assembly'))).toBeNull()
})

test('records a node that has extras of its own and no mesh', async () => {
	const gltf = await parse([
		{ name: 'Assembly', children: [1], extras: { revision: 'C' } },
		{ name: 'Bolt', mesh: 0 },
	])

	recordGltfExtras(gltf)

	expect(fileProperties(gltf.scene.getObjectByName('Assembly'))).toEqual({ kind: 'gltf', node: { revision: 'C' }, mesh: null })
})

test('records nothing for a file without extras, or with extras that are not an object', async () => {
	const gltf = await parse([
		{ name: 'Assembly', children: [1], extras: 'a note' },
		{ name: 'Bolt', mesh: 0, extras: {} },
	])

	recordGltfExtras(gltf)

	gltf.scene.traverse((object) => expect(fileProperties(object)).toBeNull())
})

test('leaves userData as GLTFLoader made it', async () => {
	const gltf = await parse([{ name: 'Bolt', mesh: 0, extras: { partNumber: 'B-12' } }])
	const before = JSON.stringify(gltf.scene.getObjectByName('Bolt').userData)

	recordGltfExtras(gltf)

	expect(JSON.stringify(gltf.scene.getObjectByName('Bolt').userData)).toBe(before)
})
