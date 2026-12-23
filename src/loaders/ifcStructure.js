/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Name and group an IFC model's elements, after it has been drawn.
 *
 * The loader draws one mesh per (element x geometry), flat, and knows each element only by
 * its express ID. When the Parts panel is first shown, ifcProperties.js reads what the
 * file says about those elements (`describe`), and this gives them their names and types
 * and puts each under the storey, building or space that contains it, a piece of something
 * (a curtain wall's panel) in a group for the whole. The groups carry no transform, so
 * nothing moves.
 *
 * Plain module, no DOM.
 */

import { Group } from 'three'
import { needsIfcName } from '../utils/partsTree.js'

/**
 * @param {THREE.Object3D} root - The model, as the IFC loader made it
 * @param {{elements: Map, containerOf: Map, containers: Map, wholeOf?: Map}} description - From the
 *   properties reader's `describe`
 * @return {number} How many elements were named
 */
export function applyIfcStructure(root, description) {
	const { elements, containerOf, containers, wholeOf = new Map() } = description
	const wholes = new Set(wholeOf.values())
	// The drawn meshes of each element, in the order they were drawn
	const byElement = new Map()
	root.traverse((node) => {
		if (needsIfcName(node)) {
			const { expressID } = node.userData.ifc
			if (!byElement.has(expressID)) {
				byElement.set(expressID, [])
			}
			byElement.get(expressID).push(node)
		}
	})

	/**
	 * @param {number} expressID - An element
	 * @return {?object} The storey, building or space that it, or what it is a piece of, is in
	 */
	const containerInfoOf = (expressID) => {
		let outermost = expressID
		while (!containerOf.has(outermost) && wholeOf.has(outermost)) {
			outermost = wholeOf.get(outermost)
		}
		return containers.get(containerOf.get(outermost)) ?? null
	}

	const nodes = new Map()
	/**
	 * @param {number} expressID - An element
	 * @param {THREE.Mesh[]} meshes - What is drawn of it; none for a whole that is only its pieces
	 */
	const nameElement = (expressID, meshes) => {
		const info = elements.get(expressID) ?? { expressID, typeLabel: '', name: '', globalId: '' }
		const label = info.name || info.typeLabel
		let node = meshes[0]
		if (meshes.length === 1 && !wholes.has(expressID)) {
			Object.assign(node.userData.ifc, info)
		} else {
			node = new Group()
			node.userData.ifc = { ...info }
			meshes.forEach((mesh, i) => {
				mesh.name = meshes.length > 1 ? `${label} (${i + 1}/${meshes.length})` : label || mesh.name
				node.add(mesh)
			})
		}
		const containerInfo = containerInfoOf(expressID)
		if (containerInfo) {
			node.userData.ifc.storey = containerInfo.name
		}
		node.name = label || node.name
		nodes.set(expressID, node)
	}

	const containerGroups = new Map()
	const placed = new Set()
	/**
	 * @param {number} expressID - An element
	 * @param {THREE.Object3D} parent - Where to put what nothing holds
	 */
	const place = (expressID, parent) => {
		if (placed.has(expressID)) {
			return
		}
		placed.add(expressID)
		if (!nodes.has(expressID)) {
			nameElement(expressID, [])
		}
		const node = nodes.get(expressID)
		const container = containerOf.get(expressID)
		const containerInfo = container === undefined ? null : containers.get(container)
		if (!containerInfo) {
			if (wholeOf.has(expressID)) {
				place(wholeOf.get(expressID), parent)
				nodes.get(wholeOf.get(expressID)).add(node)
			} else if (node.parent !== parent) {
				parent.add(node)
			}
			return
		}
		if (!containerGroups.has(container)) {
			const group = new Group()
			group.name = containerInfo.name
			group.userData.ifc = { ...containerInfo }
			containerGroups.set(container, group)
			parent.add(group)
		}
		containerGroups.get(container).add(node)
	}

	// Where each was drawn, before naming moves its meshes into a group
	const parents = new Map([...byElement].map(([expressID, meshes]) => [expressID, meshes[0].parent]))
	byElement.forEach((meshes, expressID) => nameElement(expressID, meshes))
	byElement.forEach((meshes, expressID) => place(expressID, parents.get(expressID)))
	return byElement.size
}
