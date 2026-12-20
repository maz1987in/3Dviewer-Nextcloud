/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * What is done once to a model's materials reaches the variants that are not showing. Reading
 * the variants of a file, and switching, is in tests/unit/loaders/gltfVariants.test.js.
 */
import * as THREE from 'three'
import { recordVariants, showVariant } from '../../../src/utils/materialVariants.js'
import { createMetalReflections } from '../../../src/utils/metalReflections.js'
import { optimizeAllTextures } from '../../../src/utils/textureOptimizer.js'
import { disposeObject } from '../../../src/utils/three-utils.js'
import { useModelStats } from '../../../src/composables/useModelStats.js'

/**
 * A part that is matt, and steel in its one variant.
 *
 * @return {object} The model and the two materials
 */
function model() {
	const own = new THREE.MeshStandardMaterial({ name: 'matt', metalness: 0 })
	const steel = new THREE.MeshStandardMaterial({ name: 'steel', metalness: 1, map: new THREE.Texture({ width: 64, height: 64 }) })
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(), own)
	const root = new THREE.Group().add(mesh)
	recordVariants(root, ['steel'], [{ mesh, own, byVariant: new Map([[0, steel]]) }])
	return { root, own, steel }
}

it('gives a metal that is not showing yet the room to reflect', () => {
	const { root, steel } = model()

	const takeAway = createMetalReflections().apply(root)
	expect(steel.envMap.isCubeTexture).toBe(true)

	takeAway()
	expect(steel.envMap).toBeNull()
})

it('looks at the size of a texture that is not showing yet', () => {
	expect(optimizeAllTextures(model().root, THREE, 'low')).toEqual({ optimized: 0, skipped: 1 })
})

it('frees every variant\'s material with the model', () => {
	const { root, own, steel } = model()
	const freed = []
	own.addEventListener('dispose', () => freed.push('own'))
	steel.addEventListener('dispose', () => freed.push('steel'))

	disposeObject(root)

	expect(new Set(freed)).toEqual(new Set(['own', 'steel']))
})

it('puts the materials of the variant showing in the statistics', () => {
	const { root } = model()
	const { analyzeModel, refreshMaterials, modelStats } = useModelStats()
	analyzeModel(root, 'chair.glb', 1000)
	expect(modelStats.value).toMatchObject({ materialCount: 1, textureCount: 0, faces: 12 })

	showVariant(root, 0)
	refreshMaterials(root)

	expect(modelStats.value).toMatchObject({ materials: [{ name: 'steel' }], textureCount: 1, faces: 12, format: 'glb' })
})
