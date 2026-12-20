/**
 * @jest-environment node
 */
/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Textures need a browser: tests/playwright/gltf-kinds.spec.ts.
 */
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { SpecularGlossiness } from '../../../src/loaders/gltfSpecularGlossiness.js'

const NAME = 'KHR_materials_pbrSpecularGlossiness'

/**
 * @param {object} material - A material of the file
 * @return {Promise<object>} What it becomes
 */
async function load(material) {
	const loader = new GLTFLoader()
	loader.register((parser) => new SpecularGlossiness(parser))
	const json = { asset: { version: '2.0' }, extensionsUsed: [NAME], extensionsRequired: [NAME], materials: [material] }
	const gltf = await new Promise((resolve, reject) => loader.parse(JSON.stringify(json), '', resolve, reject))
	return gltf.parser.getDependency('material', 0)
}

const rgb = (color) => color.toArray().map((value) => +value.toFixed(4))

describe('SpecularGlossiness', () => {
	it('gives a material its diffuse and reflected colours, and the opposite of its glossiness', async () => {
		const material = await load({
			name: 'Paint',
			extensions: { [NAME]: { diffuseFactor: [0.2, 0.4, 0.6, 0.5], specularFactor: [0.1, 0.2, 0.3], glossinessFactor: 0.75 } },
			alphaMode: 'BLEND',
		})

		expect(material).toMatchObject({ name: 'Paint', metalness: 0, roughness: 0.25, opacity: 0.5, transparent: true })
		expect(rgb(material.color)).toEqual([0.2, 0.4, 0.6])
		expect(rgb(material.specularColor)).toEqual([0.1, 0.2, 0.3])
		// Reflected whole: at an ordinary 1.5 a twenty-fifth of it would be
		expect(((material.ior - 1) / (material.ior + 1)) ** 2).toBeGreaterThan(0.99)
	})

	it('takes the extension\'s defaults for what is left out or is no number', async () => {
		const material = await load({ extensions: { [NAME]: { glossinessFactor: 'shiny' } } })

		expect(material).toMatchObject({ metalness: 0, roughness: 0, opacity: 1 })
		expect(rgb(material.color)).toEqual([1, 1, 1])
		expect(rgb(material.specularColor)).toEqual([1, 1, 1])
	})

	it('goes before the metalness and roughness given for programs without the extension', async () => {
		const material = await load({
			pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], metallicFactor: 1 },
			extensions: { [NAME]: { diffuseFactor: [0, 1, 0, 1] } },
		})

		expect(material.metalness).toBe(0)
		expect(rgb(material.color)).toEqual([0, 1, 0])
	})

	it('leaves other materials alone', async () => {
		const material = await load({ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1], metallicFactor: 0.5 } })

		expect(material.type).toBe('MeshStandardMaterial')
		expect(material.metalness).toBe(0.5)
		expect(rgb(material.color)).toEqual([1, 0, 0])
	})

	it('reads a file without materials', async () => {
		const loader = new GLTFLoader()
		loader.register((parser) => new SpecularGlossiness(parser))

		await expect(loader.parseAsync(JSON.stringify({ asset: { version: '2.0' } }), '')).resolves.toBeDefined()
	})
})
