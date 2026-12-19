/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Something for metal to reflect. A metal has no colour of its own under a lamp beyond the
 * highlight: what it shows is its surroundings, and without any it is drawn all but black.
 * So metals get a plain grey room around them, three's RoomEnvironment, as strongly as they
 * are metal. Everything else is lit by the lamps alone and looks as it would without this.
 *
 * Runs in the thumbnail worker too, so it must not touch `document` or `window`.
 */

import { PMREMGenerator } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { logger } from './logger.js'

/** How bright the room is beside the viewer's lamps. */
const REFLECTION_STRENGTH = 0.35

/** What is this little of a metal, such as the plastic of our own loaders, is left as it is. */
export const METAL_ABOVE = 0.1

/** How much the room is blurred before it is used, as three's own examples have it. */
const BLUR = 0.04

/**
 * Whether a material is a metal, wholly or in part.
 *
 * @param {THREE.Material} material - Material to look at
 * @return {boolean} True when it should reflect the room
 */
function needsReflections(material) {
	return Boolean(material?.isMeshStandardMaterial) && material.metalness > METAL_ABOVE
}

/**
 * Call back for each metal of a model, once each.
 *
 * @param {THREE.Object3D} object3D - Model
 * @param {(material: THREE.Material) => void} visit - Called with the material
 */
function eachMetal(object3D, visit) {
	const seen = new Set()
	object3D.traverse((node) => {
		for (const material of [node.material].flat()) {
			if (!seen.has(material) && needsReflections(material)) {
				seen.add(material)
				visit(material)
			}
		}
	})
}

/**
 * The room as one renderer can use it. It is made when the first metal asks for it, so a
 * model without any costs nothing.
 *
 * @param {THREE.WebGLRenderer} renderer - Renderer that will draw the models
 * @param {number} [strength] - How bright the room is
 * @return {{ apply: (object3D: THREE.Object3D) => () => void, dispose: () => void }} `apply`
 *   gives a model's metals the room and returns how to take it away again
 */
export function createMetalReflections(renderer, strength = REFLECTION_STRENGTH) {
	let target = null

	const room = () => {
		if (!target) {
			const generator = new PMREMGenerator(renderer)
			const scene = new RoomEnvironment()
			target = generator.fromScene(scene, BLUR)
			scene.dispose()
			generator.dispose()
		}
		return target.texture
	}

	return {
		apply(object3D) {
			const before = []
			try {
				eachMetal(object3D, (material) => {
					const envMap = room()
					before.push([material, material.envMap, material.envMapIntensity])
					material.envMap = envMap
					material.envMapIntensity = strength * material.metalness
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
			target?.dispose()
			target = null
		},
	}
}
