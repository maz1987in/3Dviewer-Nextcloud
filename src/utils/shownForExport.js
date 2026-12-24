/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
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
 * The same plan writes only the parts chosen in the Parts panel (`planExport` with
 * `chosen`): the chosen nodes with all under them, the nodes above them to place them (and
 * the bones a chosen skinned mesh is bound to), and nothing else, with the own geometry of a
 * mesh above a chosen part left out as above.
 *
 * Plain module, no Vue and no DOM.
 */

import { Object3D } from 'three'
import { isDrafting } from '../drawings/drawing.js'
import { isOwnGeometryOff } from './viewerHidden.js'

/**
 * @typedef {object} ShownPlan
 * @property {THREE.Object3D[]} leftOut - The top-most hidden nodes, each with all under it
 * @property {THREE.Mesh[]} standIns - Meshes drawn without their own geometry
 */

/**
 * Whether a node draws something of its own, which a node above a chosen part must not.
 *
 * @param {THREE.Object3D} node - A node
 * @return {boolean}
 */
const drawsItself = (node) => Boolean(node.isMesh || node.isLine || node.isPoints)

/**
 * List what an export leaves out: the parts not showing, the parts not chosen, or both.
 * Changes nothing.
 *
 * @param {THREE.Object3D} root - The model
 * @param {object} [options] - What to write
 * @param {boolean} [options.shown] - Only the parts showing
 * @param {?THREE.Object3D[]} [options.chosen] - Only these nodes and all under them; null
 *   for every part
 * @param {boolean} [options.drafting] - The text, dimensions and points that lie in a model
 *   from a DXF too, which are no part of its shape
 * @return {ShownPlan}
 */
export function planExport(root, { shown = true, chosen = null, drafting = true } = {}) {
	const leftOut = []
	const standIns = []
	const kept = chosen ? new Set(chosen) : null
	// The nodes a chosen one is under, which are kept to place it
	const above = new Set()
	const keepAbove = (node) => {
		for (let up = node; up && up !== root && !above.has(up); up = up.parent) {
			above.add(up)
		}
	}
	for (const node of chosen ?? []) {
		keepAbove(node.parent)
		// A skinned mesh chosen is drawn by its bones: they are kept to bind it, as nodes
		// that place, and what else hangs off them is left out unless chosen
		node.traverse((inside) => {
			if (inside.isSkinnedMesh) {
				inside.skeleton?.bones.forEach((bone) => bone && keepAbove(bone))
			}
		})
	}
	const walk = (node, inside) => {
		for (const child of node.children) {
			if ((shown && !child.visible) || (!drafting && isDrafting(child))) {
				leftOut.push(child)
				continue
			}
			const childInside = inside || kept.has(child)
			if (!childInside && !above.has(child)) {
				leftOut.push(child)
				continue
			}
			if ((shown && isOwnGeometryOff(child)) || (!childInside && drawsItself(child))) {
				standIns.push(child)
			}
			walk(child, childInside)
		}
	}
	walk(root, !kept || kept.has(root))
	return { leftOut, standIns }
}

/**
 * List what an export of the parts showing leaves out. Changes nothing.
 *
 * @param {THREE.Object3D} root - The model
 * @return {ShownPlan}
 */
export function planShownOnly(root) {
	return planExport(root, { shown: true })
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
 * @return {THREE.Object3D} A node with its name, transform (its pivot too: GLTFExporter
 *   and the 3MF writer recompute matrices with it) and userData, to hold its children
 */
function standInFor(mesh) {
	const standIn = new Object3D()
	standIn.name = mesh.name
	standIn.userData = mesh.userData
	standIn.pivot = mesh.pivot ? mesh.pivot.clone() : null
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
	return copyWithin(withShownOnly, root, cloneTree)
}

/**
 * A copy of the model made within `scope`, which runs one synchronous call with parts left
 * out (see `copyShown`).
 *
 * @param {(root: THREE.Object3D, fn: () => THREE.Object3D) => THREE.Object3D} scope - Runs
 *   one call with parts left out, as `withShownOnly`
 * @param {THREE.Object3D} root - The model
 * @param {(node: THREE.Object3D) => THREE.Object3D} cloneTree - three's `SkeletonUtils.clone`
 * @return {THREE.Object3D} The copy
 */
function copyWithin(scope, root, cloneTree) {
	return scope(root, () => {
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
 * The calls an export makes to leave parts out (`planShownOnly`, `withPlan`,
 * `withShownOnly`, `copyShown`), bound to what it writes: the parts showing, the parts
 * chosen, or the parts chosen that are showing.
 *
 * @param {object} what - What to write
 * @param {boolean} [what.shown] - Only the parts showing
 * @param {?THREE.Object3D[]} [what.chosen] - Only these nodes and all under them
 * @param {boolean} [what.drafting] - A DXF's text, dimensions and points too
 * @return {object} `planShownOnly(root)`, `withPlan(plan, fn)`, `withShownOnly(root, fn)` and
 *   `copyShown(root, cloneTree)`, as this module's own
 */
export function exportScope({ shown = true, chosen = null, drafting = true } = {}) {
	const plan = (root) => planExport(root, { shown, chosen, drafting })
	const within = (root, fn) => withPlan(plan(root), fn)
	return {
		planShownOnly: plan,
		withPlan,
		withShownOnly: within,
		copyShown: (root, cloneTree) => copyWithin(within, root, cloneTree),
	}
}
