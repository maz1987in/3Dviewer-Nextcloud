/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A glTF node's `extras` and its mesh's, kept for the Parts panel.
 *
 * GLTFLoader copies `extras` into `userData` beside keys of its own, so once loaded they
 * cannot be told apart. They are read from the parsed JSON instead, through the parser's
 * map from each object to its node.
 */

import { setFileProperties } from '../utils/fileProperties.js'

/**
 * @param {unknown} extras - A glTF `extras` value
 * @param {string[]} [skip] - Keys to leave out
 * @return {?object} It, when it is an object with something in it; otherwise null
 */
function usable(extras, skip = []) {
	if (!extras || typeof extras !== 'object' || Array.isArray(extras)) {
		return null
	}
	const keys = Object.keys(extras).filter((key) => !skip.includes(key))
	if (keys.length === 0) {
		return null
	}
	return keys.length === Object.keys(extras).length ? extras : Object.fromEntries(keys.map((key) => [key, extras[key]]))
}

/**
 * Record, for each object of the scene that stands for a glTF node, that node's `extras`
 * and its mesh's. A mesh's `targetNames`, the convention for naming morph targets, is
 * left out.
 *
 * @param {object} gltf - What GLTFLoader's parse gave
 */
export function recordGltfExtras(gltf) {
	const parser = gltf?.parser
	const json = parser?.json
	if (!gltf?.scene || !parser?.associations || !Array.isArray(json?.nodes)) {
		return
	}
	gltf.scene.traverse((object) => {
		const index = parser.associations.get(object)?.nodes
		const nodeDef = Number.isInteger(index) ? json.nodes[index] : null
		if (!nodeDef) {
			return
		}
		const node = usable(nodeDef.extras)
		const mesh = Number.isInteger(nodeDef.mesh) ? usable(json.meshes?.[nodeDef.mesh]?.extras, ['targetNames']) : null
		if (node || mesh) {
			setFileProperties(object, { kind: 'gltf', node, mesh })
		}
	})
}
