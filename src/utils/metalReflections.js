/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Something for metal to reflect. A metal has no colour of its own under a lamp beyond the
 * highlight: what it shows is its surroundings, and without any it is drawn all but black.
 * So metals get a plain grey room around them, three's RoomEnvironment, as strongly as they
 * are metal. Everything else is lit by the lamps alone and looks as it would without this.
 *
 * Runs in the thumbnail worker too, so it must not touch `document` or `window`.
 */

import {
	CubeReflectionMapping,
	CubeTexture,
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	LinearSRGBColorSpace,
	RGBFormat,
	UnsignedInt5999Type,
} from 'three'
import { logger } from './logger.js'
import { variantMaterials } from './materialVariants.js'
import { ROOM, ROOM_BRIGHTEST, ROOM_DARKEST, ROOM_LEVELS, ROOM_SIZE } from './metalRoom.js'

/**
 * How bright the room is beside the lamps. With lamps as strong as they are, a brighter one
 * turns a white model flat, and to glTF a model that names no material is white metal.
 * MeshRenderer.php has the same room.
 */
const REFLECTION_STRENGTH = 0.25

/** What is this little of a metal, such as the plastic of our own loaders, is left as it is. */
export const METAL_ABOVE = 0.1

/** No glass or plastic bends light this much; three writes 1000 for a material that reflects its specular colour whole. */
const REFLECTS_WHOLE = 100

/**
 * Whether a material reflects its specular colour whole, as one rewritten by gltfSpecularGlossiness.js does.
 *
 * @param {THREE.Material} material - Material to look at
 * @return {boolean} True when it does
 */
export const reflectsWhole = (material) => material?.ior >= REFLECTS_WHOLE

/**
 * How much of a metal a material is: 0 for none, 1 for wholly.
 *
 * @param {THREE.Material} material - Material to look at
 * @return {number} Its metalness, or how strongly it reflects where the file gives that instead (gltfSpecularGlossiness.js)
 */
export function metalOf(material) {
	if (!material?.isMeshStandardMaterial) {
		return 0
	}
	if (!reflectsWhole(material)) {
		return material.metalness
	}
	const { r, g, b } = material.specularColor
	return Math.max(material.metalness, Math.min(1, Math.max(r, g, b) * material.specularIntensity))
}

/**
 * Call back for each metal of a model, once each, those of a variant not showing included.
 *
 * @param {THREE.Object3D} object3D - Model
 * @param {(material: THREE.Material) => void} visit - Called with the material
 */
function eachMetal(object3D, visit) {
	const seen = new Set()
	const look = (material) => {
		if (!seen.has(material) && metalOf(material) > METAL_ABOVE) {
			seen.add(material)
			visit(material)
		}
	}
	object3D.traverse((node) => [node.material].flat().forEach(look))
	variantMaterials(object3D).forEach(look)
}

/**
 * A grey light in the 32 bits of a texture that shares one exponent between its colours
 * (RGB9_E5). A computer without a graphics card reads it sooner than half floats.
 *
 * @param {number} light - Between 2^-15 and 2^15
 * @return {number} The texel
 */
function toTexel(light) {
	let exponent = Math.floor(Math.log2(light)) + 1
	let share = Math.round(light / 2 ** (exponent - 9))
	if (share === 512) {
		share = 256
		exponent++
	}
	return (((exponent + 15) << 27) | (share << 18) | (share << 9) | share) >>> 0
}

/**
 * One level of the room as the six pictures of a cube.
 *
 * @param {number[]} texels - The texel for each byte
 * @param {string} bytes - The level's bytes
 * @param {number} size - Texels along a face
 * @return {THREE.DataTexture[]} The faces
 */
function facesOf(texels, bytes, size) {
	return Array.from({ length: 6 }, (_, face) => new DataTexture(
		Uint32Array.from({ length: size * size }, (_, i) => texels[bytes.charCodeAt(face * size * size + i)]),
		size,
		size,
		RGBFormat,
		UnsignedInt5999Type,
	))
}

/**
 * The room as a texture three takes for one its own PMREMGenerator made, so it does not make
 * another of it. That takes many seconds on a computer without a graphics card.
 *
 * @return {THREE.CubeTexture} The room
 */
export function buildRoom() {
	const texels = Array.from({ length: 256 }, (_, byte) => toTexel(ROOM_DARKEST * (ROOM_BRIGHTEST / ROOM_DARKEST) ** (byte / 255)))
	const bytes = atob(ROOM)
	const levels = []
	let at = 0
	for (let level = 0; level < ROOM_LEVELS; level++) {
		const size = ROOM_SIZE >> level
		levels.push(facesOf(texels, bytes.slice(at, at + 6 * size * size), size))
		at += 6 * size * size
	}
	// Three counts the levels after the first, and takes the last but one of all for the
	// roughest: so one more, never seen
	levels.push(facesOf(texels, bytes.slice(-6), 1))

	const room = new CubeTexture(levels[0], CubeReflectionMapping, undefined, undefined, LinearFilter, LinearMipmapLinearFilter, RGBFormat, UnsignedInt5999Type, undefined, LinearSRGBColorSpace)
	room.mipmaps = levels.slice(1).map((image) => ({ image, width: ROOM_SIZE }))
	room.generateMipmaps = false
	room.isPMREMTexture = true
	room.needsUpdate = true
	return room
}

/**
 * The room for the models of one viewer. It is made when the first metal asks for it, so a
 * model without any costs nothing.
 *
 * @param {number} [strength] - How bright the room is
 * @return {{ apply: (object3D: THREE.Object3D) => () => void, dispose: () => void }} `apply`
 *   gives a model's metals the room and returns how to take it away again
 */
export function createMetalReflections(strength = REFLECTION_STRENGTH) {
	let room = null

	return {
		apply(object3D) {
			const before = []
			try {
				eachMetal(object3D, (material) => {
					room ??= buildRoom()
					before.push([material, material.envMap, material.envMapIntensity])
					material.envMap = room
					material.envMapIntensity = strength * metalOf(material)
				})
			} catch (error) {
				// Dark metal is better than no model
				logger.warn('metalReflections', 'Could not make the room metals reflect', error)
			}
			return () => {
				for (const [material, envMap, envMapIntensity] of before) {
					material.envMap = envMap
					material.envMapIntensity = envMapIntensity
				}
			}
		},
		dispose() {
			room?.dispose()
			room = null
		},
	}
}
