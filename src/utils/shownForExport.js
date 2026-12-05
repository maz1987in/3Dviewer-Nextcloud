/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * An export of only the parts showing: what is on screen, without the parts the Parts
 * panel or the file hides, and without the own geometry of a mesh the viewer draws
 * without it (the mesh above a part isolated inside it).
 *
 * The left-out nodes are taken out of the model for one synchronous call, the one in
 * which an exporter reads the scene, and put back before it returns or throws, so
 * nothing else (a thumbnail, the statistics, the next frame) sees the model changed.
 *
 * The plan is made first, outside `withExportState`, whose `withViewerHiddenShown` makes
 * the hidden parts visible again; it is applied innermost, around the exporter's call,
 * once parts are together and in their final place, so a stand-in copies final matrices.
 *
 * Plain module, no Vue and no DOM.
 */

import { Object3D } from 'three'
import { isOwnGeometryOff } from './viewerHidden.js'

/**
 * @typedef {object} ShownPlan
 * @property {THREE.Object3D[]} leftOut - The top-most hidden nodes, each with all under it
 * @property {THREE.Mesh[]} standIns - Meshes drawn without their own geometry
 */

/**
 * List what an export of the parts showing leaves out. Changes nothing.
 *
 * @param {THREE.Object3D} root - The model
 * @return {ShownPlan}
 */
export function planShownOnly(root) {
	const leftOut = []
	const standIns = []
	const walk = (node) => {
		for (const child of node.children) {
			if (!child.visible) {
				leftOut.push(child)
				continue
			}
			if (isOwnGeometryOff(child)) {
				standIns.push(child)
			}
			walk(child)
		}
	}
	walk(root)
	return { leftOut, standIns }
}

/**
 * @param {THREE.Object3D} node - A node with a parent
 * @param {THREE.Object3D} other - What takes its place in its parent's children
 */
function swap(node, other) {
	const siblings = node.parent.children
	siblings[siblings.indexOf(node)] = other
	other.parent = node.parent
	node.parent = null
}

/**
 * @param {THREE.Mesh} mesh - A mesh drawn without its own geometry
 * @return {THREE.Object3D} A node with its name and transform, to hold its children
 */
function standInFor(mesh) {
	const standIn = new Object3D()
	standIn.name = mesh.name
	standIn.position.copy(mesh.position)
	standIn.quaternion.copy(mesh.quaternion)
	standIn.scale.copy(mesh.scale)
	standIn.matrix.copy(mesh.matrix)
	standIn.matrixWorld.copy(mesh.matrixWorld)
	standIn.matrixAutoUpdate = mesh.matrixAutoUpdate
	return standIn
}

/**
 * Run `fn` with what `plan` lists taken out of the model, then put it all back, in the
 * same places, before this returns or throws. Synchronous: the model is changed only
 * while `fn` runs.
 *
 * @param {?ShownPlan} plan - From `planShownOnly`; null runs `fn` as it is
 * @param {Function} fn - A single synchronous read of the model, an exporter's `parse()`
 * @return {*} What `fn` returns
 */
export function withPlan(plan, fn) {
	if (!plan) {
		return fn()
	}
	// Undone last first, so each node goes back to the parent and place it had
	const undo = []
	try {
		for (const mesh of plan.standIns) {
			if (!mesh.parent) {
				continue
			}
			const standIn = standInFor(mesh)
			swap(mesh, standIn)
			const children = mesh.children
			mesh.children = []
			standIn.children = children
			children.forEach((child) => { child.parent = standIn })
			undo.push(() => {
				mesh.children = children
				children.forEach((child) => { child.parent = mesh })
				standIn.children = []
				swap(standIn, mesh)
			})
		}
		for (const node of plan.leftOut) {
			const parent = node.parent
			if (!parent) {
				continue
			}
			const index = parent.children.indexOf(node)
			parent.children.splice(index, 1)
			node.parent = null
			undo.push(() => {
				parent.children.splice(index, 0, node)
				node.parent = parent
			})
		}
		return fn()
	} finally {
		for (let i = undo.length - 1; i >= 0; i--) {
			undo[i]()
		}
	}
}

/**
 * Run `fn` with only the parts showing in the model (`planShownOnly`, then `withPlan`).
 *
 * @param {THREE.Object3D} root - The model
 * @param {Function} fn - A single synchronous read of the model
 * @return {*} What `fn` returns
 */
export function withShownOnly(root, fn) {
	return withPlan(planShownOnly(root), fn)
}

/**
 * A copy of the parts showing, for an exporter that reads the model across `await`s
 * (three's GLTFExporter and USDZExporter), which `withPlan` cannot cover: made in one
 * synchronous call, then the model's own again. Nodes are copied; geometry, materials
 * and `userData` are shared, not copied (three's own copy writes `userData` through
 * JSON, which is slow on a big model and throws on what JSON cannot hold).
 *
 * @param {THREE.Object3D} root - The model, in the state the export writes
 * @param {Function} cloneTree - three's `SkeletonUtils.clone`, which binds a copied
 *   skinned mesh to the copied bones (passed in, so it is loaded only for an export)
 * @return {THREE.Object3D} The copy
 */
export function copyShown(root, cloneTree) {
	return withShownOnly(root, () => {
		const nodes = []
		root.traverse((node) => nodes.push([node, node.userData]))
		nodes.forEach(([node]) => { node.userData = {} })
		let copy
		try {
			copy = cloneTree(root)
		} finally {
			nodes.forEach(([node, userData]) => { node.userData = userData })
		}
		let i = 0
		copy.traverse((node) => { node.userData = nodes[i++][1] })
		return copy
	})
}

/**
 * Whether the tools panel offers to export only the parts showing: while the Parts panel
 * hides or isolates something, for any format but a ZIP (the source files, always all
 * of them).
 *
 * @param {?{hidden: number, isolated: boolean}} summary - The Parts panel's summary, or
 *   nothing before the panel is loaded
 * @param {string} format - The export format chosen
 * @return {boolean}
 */
export function offersShownOnly(summary, format) {
	return Boolean(summary && (summary.hidden > 0 || summary.isolated) && format !== 'zip')
}
