/**
 * @jest-environment node
 */
/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import * as THREE from 'three'
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { buildUsdz } from '../../../src/utils/usdz.js'

const colour = (...rgb) => new THREE.Color().setRGB(...rgb, THREE.LinearSRGBColorSpace)

describe('buildUsdz', () => {
	it('writes what reflects its specular colour whole as paint or as metal, not as a mirror', async () => {
		const physical = (name, color, specularColor) => new THREE.MeshPhysicalMaterial({ name, color, specularColor, ior: 1000, metalness: 0, roughness: 0.5 })
		const paint = physical('Paint', colour(0, 0.5, 0), colour(0.04, 0.04, 0.04))
		const gold = physical('Gold', colour(0, 0, 0), colour(1, 0.75, 0.25))
		const model = new THREE.Group().add(...[paint, [gold, paint]].map((material) => new THREE.Mesh(new THREE.BoxGeometry(), material)))

		const usda = strFromU8(unzipSync(await buildUsdz(model, { millimetresPerUnit: 1000 }))['model.usda'])

		expect(usda.match(/inputs:ior = \S+/g)).toEqual(['inputs:ior = 1.5', 'inputs:ior = 1.5'])
		expect(usda).toContain('inputs:diffuseColor = (0, 0.5, 0)')
		expect(usda).toContain('inputs:diffuseColor = (1, 0.75, 0.25)')
		expect(usda.match(/inputs:metallic = \S+/g).sort()).toEqual(['inputs:metallic = 0', 'inputs:metallic = 1'])
		// The model on screen keeps its own
		expect(model.children.map(({ material }) => material)).toEqual([paint, [gold, paint]])
		expect(model.children[0].material).toBe(paint)
		expect(paint.ior).toBe(1000)
	})
})
