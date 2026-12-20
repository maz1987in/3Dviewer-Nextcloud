/**
 * @jest-environment node
 */
/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { loadVariants } from '../../../src/loaders/gltfVariants.js'
import { showVariant, variantMaterials, variantsOf } from '../../../src/utils/materialVariants.js'

const NAME = 'KHR_materials_variants'

const POSITIONS = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer)

/**
 * @param {object} json - A file's JSON
 * @return {ArrayBuffer} It as a GLB, with the positions in it
 */
function glb(json) {
	const text = JSON.stringify(json)
	const head = Buffer.from(text.padEnd(Math.ceil(text.length / 4) * 4))
	const bytes = Buffer.alloc(28 + head.length + POSITIONS.length)
	const parts = [0x46546C67, 2, bytes.length, head.length, 0x4E4F534A]
	parts.forEach((value, i) => bytes.writeUInt32LE(value, i * 4))
	head.copy(bytes, 20)
	bytes.writeUInt32LE(POSITIONS.length, 20 + head.length)
	bytes.writeUInt32LE(0x004E4942, 24 + head.length)
	POSITIONS.copy(bytes, 28 + head.length)
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
}

/**
 * @param {Array<object>} primitives - Each `{ material, mappings, attributes }`
 * @param {Array} variants - The file's variants
 * @return {Promise<object>} The loaded file
 */
async function load(primitives, variants = [{ name: 'red' }, { name: 'blue' }]) {
	const json = {
		asset: { version: '2.0' },
		extensionsUsed: [NAME],
		extensions: { [NAME]: { variants } },
		buffers: [{ byteLength: 36 }],
		bufferViews: [{ buffer: 0, byteLength: 36 }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
		materials: ['grey', 'red', 'blue'].map((name) => ({ name })),
		meshes: primitives.map(({ material, mappings, attributes = {} }) => ({
			primitives: [{ attributes: { POSITION: 0, ...attributes }, material, ...(mappings ? { extensions: { [NAME]: { mappings } } } : {}) }],
		})),
		nodes: primitives.map((_, mesh) => ({ mesh })),
		scenes: [{ nodes: primitives.map((_, node) => node) }],
		scene: 0,
	}
	const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(glb(json), '', resolve, reject))
	await loadVariants(gltf)
	return gltf
}

const RED_AND_BLUE = [{ material: 1, variants: [0] }, { material: 2, variants: [1] }]
const names = ({ scene }) => scene.children.map(({ material }) => material.name)

describe('loadVariants', () => {
	let warn
	beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}) })
	afterEach(() => warn.mockRestore())

	it('opens in the file\'s own look and switches what each variant names', async () => {
		const gltf = await load([{ material: 0, mappings: RED_AND_BLUE }, { material: 0 }])

		expect(variantsOf(gltf.scene)).toEqual({ names: ['red', 'blue'], own: true, shown: null })
		expect(names(gltf)).toEqual(['grey', 'grey'])

		expect(showVariant(gltf.scene, 1)).toBe(true)
		expect(names(gltf)).toEqual(['blue', 'grey'])
		expect(variantsOf(gltf.scene).shown).toBe(1)

		showVariant(gltf.scene, null)
		expect(names(gltf)).toEqual(['grey', 'grey'])
	})

	it('does not offer the file\'s own look beside a variant that is the same', async () => {
		const gltf = await load([{ material: 2, mappings: RED_AND_BLUE }])

		expect(variantsOf(gltf.scene)).toEqual({ names: ['red', 'blue'], own: false, shown: 1 })
	})

	it('gives a mesh a variant leaves out its own material', async () => {
		const gltf = await load([
			{ material: 0, mappings: RED_AND_BLUE },
			{ material: 0, mappings: [{ material: 2, variants: [1] }] },
		])

		showVariant(gltf.scene, 1)
		showVariant(gltf.scene, 0)
		expect(names(gltf)).toEqual(['red', 'grey'])
	})

	it('gives a mesh with vertex colours a variant\'s material that shows them', async () => {
		const gltf = await load([{ material: 0, mappings: RED_AND_BLUE, attributes: { COLOR_0: 0 } }, { material: 1 }])

		showVariant(gltf.scene, 0)
		expect(gltf.scene.children.map(({ material }) => [material.name, material.vertexColors])).toEqual([['red', true], ['red', false]])
	})

	it('leaves nothing of the extension for an export to write', async () => {
		const gltf = await load([{ material: 0, mappings: RED_AND_BLUE }])

		expect(gltf.scene.children[0].userData).toEqual({})
	})

	it('has nothing to offer where there is nothing to choose', async () => {
		const nothingMapped = await load([{ material: 0 }])
		const onlyItsOwn = await load([{ material: 1, mappings: [{ material: 1, variants: [0] }] }], [{ name: 'red' }])

		expect(variantsOf(nothingMapped.scene)).toBeNull()
		expect(variantsOf(onlyItsOwn.scene)).toBeNull()
		expect(variantsOf(null)).toBeNull()
		expect(variantMaterials(nothingMapped.scene)).toEqual([])
	})

	it('opens a file whose variants are damaged, with those that can be read', async () => {
		const gltf = await load([
			{ material: 0, mappings: [{ material: 99, variants: [0] }, { material: 2, variants: [1, 7, 'length'] }, null, { material: 1 }] },
			{ material: 0, mappings: 'none' },
		], [{ name: 5 }, { name: ' blue ' }])

		expect(variantsOf(gltf.scene)).toEqual({ names: ['', 'blue'], own: false, shown: 0 })
		showVariant(gltf.scene, 1)
		expect(names(gltf)).toEqual(['blue', 'grey'])
	})

	it('refuses a variant the model does not have', async () => {
		const gltf = await load([{ material: 0, mappings: RED_AND_BLUE }])

		for (const variant of [2, -1, 0.5, '1', undefined]) {
			expect(showVariant(gltf.scene, variant)).toBe(false)
		}
		expect(names(gltf)).toEqual(['grey'])
	})
})
