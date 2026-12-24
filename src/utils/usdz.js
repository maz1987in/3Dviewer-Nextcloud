/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Writing a model as USDZ at its real size, for the USDZ download and for AR Quick Look
 * (View in AR on an iPhone or iPad).
 */

import { Group } from 'three'
import { withOwnPlace } from '../compare/openPlace.js'
import { NothingToExportError } from './exportErrors.js'
import { metalOf, reflectsWhole } from './metalReflections.js'

/**
 * Whether anything under `object` that the viewer shows can go into a file of
 * surfaces: a mesh with at least one triangle's worth of vertices, or, for formats
 * that hold point clouds, a point.
 * @param {THREE.Object3D} object - The model
 * @param {object} [options] - Options
 * @param {boolean} [options.points] - Count point clouds too
 * @return {boolean}
 */
export function hasSurfaces(object, { points = false } = {}) {
	let found = false
	// What the viewer shows: a mesh inside a hidden group does not count
	const walk = typeof object.traverseVisible === 'function' ? 'traverseVisible' : 'traverse'
	object[walk]((child) => {
		const count = child.geometry?.attributes?.position?.count ?? 0
		if ((child.isMesh && count >= 3) || (points && child.isPoints && count > 0)) found = true
	})
	return found
}

/**
 * The USDZ file for a model, in metres.
 *
 * AR Quick Look shows a model at its real size, and three's exporter declares one
 * unit a metre (`metersPerUnit = 1`). A model in millimetres (an STL, say) goes in
 * under a 1/1000 scale, so a 100 mm part is 100 mm on the table, not 100 m; a glTF,
 * already in metres, goes in as it is.
 *
 * The exporter is loaded here, when the first file is made, so nothing that opens a
 * model carries it.
 *
 * @param {THREE.Object3D} object - The model
 * @param {object} [options] - Options
 * @param {number} [options.millimetresPerUnit] - Millimetres per scene unit, from the
 *   format the model was loaded from (utils/sourceUnits.js)
 * @return {Promise<Uint8Array>} The file's bytes
 * @throws {NothingToExportError} When the model has no triangles to write
 */
export async function buildUsdz(object, { millimetresPerUnit = 1 } = {}) {
	if (!withOwnPlace(object, () => hasSurfaces(object))) {
		throw new NothingToExportError('USDZ')
	}
	const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js')
	const { drawnTree } = await import('./drawnMeshes.js')
	// The exporter has read every matrix by the time it returns its promise
	return withOwnPlace(object, () => {
		object.updateWorldMatrix(true, true)
		// The exporter knows no bones, morph targets or instances: in the pose it is in, each copy its own
		const drawn = drawnTree(object)
		return withUsdMaterials(drawn, () => new USDZExporter().parseAsync(inMetres(drawn, millimetresPerUnit)))
	})
}

/**
 * Run `fn` with materials USDZ can say in place of those that reflect their specular colour
 * whole: the exporter writes their index of refraction but not that colour, so each would be
 * a mirror. One that reflects more than it scatters, and by no texture, is written as the
 * metal it stands for; the others by their own colour alone.
 *
 * @param {THREE.Object3D} object - The model, changed only while `fn` runs
 * @param {Function} fn - A call that has read the materials by the time it returns, as the exporter's has
 * @return {*} What `fn` returns
 */
function withUsdMaterials(object, fn) {
	const made = new Map()
	const before = []
	const forUsd = (material) => {
		if (!reflectsWhole(material)) {
			return material
		}
		if (!made.has(material)) {
			const plain = material.clone()
			plain.ior = 1.5
			if (!material.specularColorMap && metalOf(material) > 0.5) {
				plain.metalness = 1
				plain.color.copy(material.specularColor)
				plain.map = null
			}
			made.set(material, plain)
		}
		return made.get(material)
	}
	object.traverse((node) => {
		if ([node.material].flat().some(reflectsWhole)) {
			before.push([node, node.material])
			node.material = Array.isArray(node.material) ? node.material.map(forUsd) : forUsd(node.material)
		}
	})
	try {
		return fn()
	} finally {
		before.forEach(([node, material]) => { node.material = material })
	}
}

/**
 * The model for an exporter that writes metres (USDZ, glTF): the model itself when a
 * scene unit is a metre already, or else a group named "Model" that scales it to metres.
 * The model is listed as the group's child for the exporter only, which reads each
 * object's local matrix and its children; it is not moved out of the scene.
 *
 * @param {THREE.Object3D} object - The model
 * @param {number} millimetresPerUnit - Millimetres per scene unit (utils/sourceUnits.js)
 * @return {THREE.Object3D} What to give the exporter
 */
export function inMetres(object, millimetresPerUnit) {
	const metresPerUnit = millimetresPerUnit / 1000
	if (metresPerUnit === 1 || !(Number.isFinite(metresPerUnit) && metresPerUnit > 0)) {
		return object
	}
	const group = new Group()
	group.name = 'Model'
	group.scale.setScalar(metresPerUnit)
	group.updateMatrix()
	group.children = [object]
	return group
}
