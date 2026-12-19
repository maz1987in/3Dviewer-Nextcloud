/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import * as THREE from 'three'
import { createMetalReflections } from '../../../src/utils/metalReflections.js'

const mockFromScene = jest.fn()
const mockDispose = jest.fn()

jest.mock('three', () => ({
	...jest.requireActual('three'),
	PMREMGenerator: jest.fn(() => ({ fromScene: mockFromScene, dispose: jest.fn() })),
}))
jest.mock('three/examples/jsm/environments/RoomEnvironment.js', () => ({
	RoomEnvironment: jest.fn(() => ({ dispose: jest.fn() })),
}))
jest.mock('../../../src/utils/logger.js', () => ({ logger: { warn: jest.fn() } }))

const room = { isTexture: true }
const mesh = (material) => new THREE.Mesh(new THREE.BufferGeometry(), material)
const standard = (metalness) => new THREE.MeshStandardMaterial({ metalness })

describe('createMetalReflections', () => {
	beforeEach(() => {
		mockDispose.mockReset()
		mockFromScene.mockReset().mockReturnValue({ texture: room, dispose: mockDispose })
	})

	it('gives metals the room, as strongly as they are metal', () => {
		const [steel, paint] = [standard(1), standard(0.5)]
		const model = new THREE.Group().add(mesh(steel), mesh([paint, steel]))

		createMetalReflections({}).apply(model)

		expect(steel.envMap).toBe(room)
		expect(paint.envMap).toBe(room)
		expect(paint.envMapIntensity).toBeCloseTo(steel.envMapIntensity / 2)
		expect(mockFromScene).toHaveBeenCalledTimes(1)
	})

	it('leaves everything else alone and makes no room for it', () => {
		const others = [standard(0), standard(0.1), new THREE.MeshPhongMaterial(), new THREE.MeshBasicMaterial()]
		const model = new THREE.Group().add(...others.map(mesh), new THREE.Group())

		createMetalReflections({}).apply(model)

		others.forEach((material) => expect(material.envMap ?? null).toBeNull())
		expect(mockFromScene).not.toHaveBeenCalled()
	})

	it('takes the room away again, back to what was there', () => {
		const viewerRoom = { isTexture: true }
		const steel = standard(1)
		steel.envMap = viewerRoom
		steel.envMapIntensity = 0.7

		const takeAway = createMetalReflections({}, 0.25).apply(mesh(steel))
		expect(steel.envMap).toBe(room)
		expect(steel.envMapIntensity).toBe(0.25)
		takeAway()

		expect(steel.envMap).toBe(viewerRoom)
		expect(steel.envMapIntensity).toBe(0.7)
	})

	it('leaves the model as it is when the room cannot be made', () => {
		mockFromScene.mockImplementation(() => { throw new Error('no float textures') })
		const steel = standard(1)

		expect(() => createMetalReflections({}).apply(mesh(steel))()).not.toThrow()
		expect(steel.envMap).toBeNull()
		expect(steel.envMapIntensity).toBe(1)
	})

	it('frees the room, and makes another if it is used again', () => {
		const reflections = createMetalReflections({})
		reflections.dispose()
		expect(mockDispose).not.toHaveBeenCalled()

		reflections.apply(mesh(standard(1)))
		reflections.dispose()
		expect(mockDispose).toHaveBeenCalledTimes(1)

		reflections.apply(mesh(standard(1)))
		expect(mockFromScene).toHaveBeenCalledTimes(2)
	})
})
