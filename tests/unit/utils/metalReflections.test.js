/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import * as THREE from 'three'
import { buildRoom, createMetalReflections } from '../../../src/utils/metalReflections.js'
import { logger } from '../../../src/utils/logger.js'

jest.mock('../../../src/utils/logger.js', () => ({ logger: { warn: jest.fn() } }))

const mesh = (material) => new THREE.Mesh(new THREE.BufferGeometry(), material)
const standard = (metalness) => new THREE.MeshStandardMaterial({ metalness })

describe('createMetalReflections', () => {
	afterEach(() => jest.restoreAllMocks())

	it('gives metals the room, as strongly as they are metal', () => {
		const [steel, paint] = [standard(1), standard(0.5)]
		const model = new THREE.Group().add(mesh(steel), mesh([paint, steel]))

		createMetalReflections().apply(model)

		expect(steel.envMap.isCubeTexture).toBe(true)
		expect(paint.envMap).toBe(steel.envMap)
		expect(paint.envMapIntensity).toBeCloseTo(steel.envMapIntensity / 2)
	})

	it('leaves everything else alone', () => {
		const others = [standard(0), standard(0.1), new THREE.MeshPhongMaterial(), new THREE.MeshBasicMaterial()]
		const model = new THREE.Group().add(...others.map(mesh), new THREE.Group())

		createMetalReflections().apply(model)

		others.forEach((material) => expect(material.envMap ?? null).toBeNull())
	})

	it('gives it to what reflects as a metal without metalness, as older glTF files say it', () => {
		const physical = (specularColor, ior) => new THREE.MeshPhysicalMaterial({ metalness: 0, ior, specularColor: new THREE.Color().setScalar(specularColor) })
		const [chrome, plastic, glass] = [physical(0.8, 1000), physical(0.04, 1000), physical(1, 1.5)]

		createMetalReflections(0.5).apply(new THREE.Group().add(...[chrome, plastic, glass].map(mesh)))

		expect(chrome.envMap.isCubeTexture).toBe(true)
		expect(chrome.envMapIntensity).toBeCloseTo(0.4)
		expect(plastic.envMap).toBeNull()
		expect(glass.envMap).toBeNull()
	})

	it('takes the room away again, back to what was there', () => {
		const viewerRoom = { isTexture: true }
		const steel = standard(1)
		steel.envMap = viewerRoom
		steel.envMapIntensity = 0.7

		const takeAway = createMetalReflections(0.25).apply(mesh(steel))
		expect(steel.envMap).not.toBe(viewerRoom)
		expect(steel.envMapIntensity).toBe(0.25)
		takeAway()

		expect(steel.envMap).toBe(viewerRoom)
		expect(steel.envMapIntensity).toBe(0.7)
	})

	it('leaves the model as it is when the room cannot be made', () => {
		jest.spyOn(globalThis, 'atob').mockImplementation(() => { throw new Error('no') })
		const steel = standard(1)

		expect(() => createMetalReflections().apply(mesh(steel))()).not.toThrow()
		expect(steel.envMap).toBeNull()
		expect(steel.envMapIntensity).toBe(1)
		expect(logger.warn).toHaveBeenCalled()
	})

	it('frees the room, and makes another if it is used again', () => {
		const reflections = createMetalReflections()
		reflections.dispose()
		const [first, second] = [standard(1), standard(1)]
		reflections.apply(mesh(first))
		const gone = jest.fn()
		first.envMap.addEventListener('dispose', gone)
		reflections.dispose()
		expect(gone).toHaveBeenCalledTimes(1)

		reflections.apply(mesh(second))
		expect(second.envMap).not.toBe(first.envMap)
	})
})

describe('buildRoom', () => {
	/** The light of a texel: three shares of nine bits and one exponent. */
	const lightOf = (texel) => (texel & 511) * 2 ** ((texel >>> 27) - 24)

	it('is what three takes for a room it prepared itself, roughest level last but one', () => {
		const room = buildRoom()
		const sizes = [room.image, ...room.mipmaps.map(({ image }) => image)].map((faces) => faces.map((face) => face.image.width))

		expect(room.isPMREMTexture).toBe(true)
		expect(sizes.map(([size]) => size)).toEqual([64, 32, 16, 8, 4, 2, 1])
		sizes.forEach((faces) => expect(new Set(faces).size === 1 && faces.length).toBe(6))
	})

	it('is brightest above and dim below, as the server has it (Room.php)', () => {
		const roughest = buildRoom().mipmaps[4].image
		const mean = (face) => {
			const texels = [...roughest[face].image.data]
			return texels.reduce((sum, texel) => sum + lightOf(texel), 0) / texels.length
		}

		expect(mean(2)).toBeGreaterThan(1.3)
		expect(mean(2)).toBeLessThan(1.9)
		expect(mean(3)).toBeGreaterThan(0.45)
		expect(mean(3)).toBeLessThan(0.7)
	})
})
