/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Reads the variants of a glTF file (KHR_materials_variants): names, and for each mesh which
 * material it has in which variant. GLTFLoader loads only the materials a file opens with, so
 * the others are loaded here, all at once while the decoders their textures may need are
 * still running, and switching is then immediate.
 */

import { logger } from '../utils/logger.js'
import { recordVariants } from '../utils/materialVariants.js'

const EXTENSION = 'KHR_materials_variants'

/**
 * Take the extension's data off an object. GLTFLoader leaves what it doesn't know in
 * `userData`, which an export would write into the file it makes.
 *
 * @param {THREE.Object3D} object - A loaded object
 * @return {Array} Its mappings from materials to variants; none when it has no such data
 */
function takeMappings(object) {
	const extensions = object.userData?.gltfExtensions
	const mappings = extensions?.[EXTENSION]?.mappings
	if (extensions && EXTENSION in extensions) {
		delete extensions[EXTENSION]
		if (Object.keys(extensions).length === 0) {
			delete object.userData.gltfExtensions
		}
	}
	return Array.isArray(mappings) ? mappings : []
}

/**
 * The material of a glTF file as a mesh needs it: GLTFLoader gives a mesh with, say, vertex
 * colours a copy of its material that shows them.
 *
 * @param {object} parser - GLTFLoader's parser
 * @param {THREE.Mesh} mesh - The mesh
 * @param {number} index - The material's number in the file
 * @return {Promise<?THREE.Material>} It, or null when it can't be loaded
 */
async function materialFor(parser, mesh, index) {
	try {
		const material = await parser.getDependency('material', index)
		const own = mesh.material
		try {
			mesh.material = material
			parser.assignFinalMaterial(mesh)
			return mesh.material
		} finally {
			mesh.material = own
		}
	} catch (error) {
		// One look less is better than no model
		logger.warn('gltfVariants', 'Could not load a variant\'s material', { index, error })
		return null
	}
}

/**
 * Load the variants of a file and record them (utils/materialVariants.js).
 *
 * @param {object} gltf - What GLTFLoader's parse gave
 */
export async function loadVariants(gltf) {
	const named = gltf?.parser?.json?.extensions?.[EXTENSION]?.variants
	if (!gltf?.scene || !Array.isArray(named) || named.length === 0) {
		return
	}
	const mapped = []
	gltf.scene.traverse((object) => {
		const mappings = takeMappings(object)
		if (object.material && !Array.isArray(object.material) && mappings.length > 0) {
			mapped.push({ mesh: object, mappings })
		}
	})
	const meshes = await Promise.all(mapped.map(async ({ mesh, mappings }) => {
		const byVariant = new Map()
		await Promise.all(mappings.map(async (mapping) => {
			const variants = Array.isArray(mapping?.variants) ? mapping.variants.filter((variant) => named[variant] !== undefined) : []
			const material = variants.length > 0 ? await materialFor(gltf.parser, mesh, mapping.material) : null
			if (material) {
				variants.forEach((variant) => byVariant.set(variant, material))
			}
		}))
		return { mesh, own: mesh.material, byVariant }
	}))
	const changed = meshes.filter(({ byVariant }) => byVariant.size > 0)
	if (changed.length > 0) {
		recordVariants(gltf.scene, named.map((variant) => (typeof variant?.name === 'string' ? variant.name.trim() : '')), changed)
	}
}
