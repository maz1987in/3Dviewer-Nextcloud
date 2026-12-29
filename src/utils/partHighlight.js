/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The tint on the part chosen in the Parts panel.
 *
 * Nothing on the model changes. For each mesh of the chosen part, a second mesh that
 * shares its geometry is drawn over it in a translucent accent colour, in the scene and
 * not under the model, so it is never exported, measured, counted or picked. It follows
 * its mesh by copying the mesh's world matrix as it is drawn, which keeps it on the part
 * when Exploded view or an animation moves it, and a render mode (which swaps the mesh's
 * material) cannot touch it.
 *
 * Past MAX_TINTED meshes (a storey of a building, chosen whole) a copy each would be that
 * many more draw calls, so the tint is one BatchedMesh instead: a copy of each shape once,
 * one instance per mesh, drawn in one call where the browser can. Each instance follows its
 * mesh's world matrix as it is drawn and hides with it, as the copies do. A part whose shapes
 * would take more than `maxBatchedBytes` to copy (points and triangles), or that the batch
 * cannot take, is shown by a box around what is drawn of it instead, worked out again when
 * parts are hidden or shown.
 *
 * Skinned and instanced meshes draw from more than their geometry and are left untinted;
 * the row in the panel and the camera still find them.
 */

import {
	BatchedMesh,
	Box3,
	Box3Helper,
	BufferAttribute,
	BufferGeometry,
	Color,
	DoubleSide,
	Group,
	Mesh,
	MeshBasicMaterial,
} from 'three'
import { logger } from './logger.js'
import { isWithPart } from './partsTree.js'

/** More meshes than this and the tint is one batch rather than a copy of each mesh. */
export const MAX_TINTED = 400
/**
 * The most a batch copies: 12 bytes a point and 4 a triangle corner, which a phone holds
 * twice, in memory and on the GPU. About 1.8 million points of a typical mesh. Past it, a box.
 */
export const MAX_BATCHED_BYTES = 64 * 1024 * 1024

const DEFAULT_COLOUR = '#0082c9'
const OPACITY = 0.45

/**
 * @param {Element} [element] - Where the accent colour is read from
 * @return {Color} The accent colour of the theme in use
 */
function accentColour(element = typeof document !== 'undefined' ? document.documentElement : null) {
	const colour = new Color()
	try {
		const css = element ? getComputedStyle(element).getPropertyValue('--tdv-color-primary').trim() : ''
		colour.set(css || DEFAULT_COLOUR)
	} catch {
		colour.set(DEFAULT_COLOUR)
	}
	return colour
}

/**
 * @param {THREE.Object3D} node - A node
 * @return {boolean} Whether it and every node above it is shown
 */
function isShown(node) {
	for (let current = node; current; current = current.parent) {
		if (!current.visible) {
			return false
		}
	}
	return true
}

/**
 * A geometry a batch takes: its points as plain floats, and an index, whatever the source
 * stores (a quantized glTF's normalized integers, an interleaved buffer, two numbers a
 * point, no index).
 *
 * @param {THREE.BufferGeometry} source - A mesh's geometry
 * @return {THREE.BufferGeometry} Its points and triangles, and nothing else
 */
function batchable(source) {
	const position = source.getAttribute('position')
	const shape = new BufferGeometry()
	if (position.isInterleavedBufferAttribute || position.normalized || position.itemSize !== 3 || !(position.array instanceof Float32Array)) {
		const points = new Float32Array(position.count * 3)
		for (let i = 0; i < position.count; i++) {
			points[i * 3] = position.getX(i)
			points[i * 3 + 1] = position.itemSize > 1 ? position.getY(i) : 0
			points[i * 3 + 2] = position.itemSize > 2 ? position.getZ(i) : 0
		}
		shape.setAttribute('position', new BufferAttribute(points, 3))
	} else {
		shape.setAttribute('position', position)
	}
	if (source.index) {
		shape.setIndex(source.index)
	} else {
		const order = position.count > 65535 ? new Uint32Array(position.count) : new Uint16Array(position.count)
		order.forEach((_, i) => { order[i] = i })
		shape.setIndex(new BufferAttribute(order, 1))
	}
	return shape
}

/**
 * @param {THREE.Mesh[]} meshes - The meshes of a part
 * @return {THREE.Box3} The box around those of them that are drawn
 */
function boxAround(meshes) {
	const around = new Box3()
	const each = new Box3()
	for (const mesh of meshes) {
		if (isShown(mesh)) {
			if (!mesh.geometry.boundingBox) {
				mesh.geometry.computeBoundingBox()
			}
			around.union(each.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld))
		}
	}
	return around
}

/**
 * @param {THREE.Scene} scene - Where the tint is drawn
 * @param {object} [options] - Limits, for tests
 * @param {number} [options.maxBatchedBytes] - The most a batch copies, in bytes
 * @return {object} See the methods below
 */
export function createPartHighlight(scene, { maxBatchedBytes = MAX_BATCHED_BYTES } = {}) {
	const group = new Group()
	group.name = 'parts-highlight'
	group.userData.tdvHelper = true
	group.matrixAutoUpdate = false
	let material = null
	// One copy each: { overlay, source }; or a batch: { batch, source, instance }; or a box
	let tinted = []
	let batch = null
	let outline = null

	const clear = () => {
		group.removeFromParent()
		group.clear()
		// The batch owns its copy of the shapes; the copies share their meshes'
		batch?.dispose()
		batch = null
		outline?.geometry.dispose()
		outline?.material.dispose()
		outline = null
		tinted = []
	}

	/**
	 * @param {THREE.Mesh[]} meshes - The meshes to batch
	 * @param {Map<THREE.BufferGeometry, ?number>} shapes - Their distinct geometries
	 */
	const fillBatch = (meshes, shapes) => {
		batch.name = 'parts-highlight-batch'
		batch.userData.tdvHelper = true
		// Every frame would cull or sort thousands of instances; the tint needs neither
		batch.perObjectFrustumCulled = false
		batch.sortObjects = false
		batch.frustumCulled = false
		batch.renderOrder = meshes.reduce((highest, { renderOrder }) => Math.max(highest, renderOrder), 1)
		batch.raycast = () => {}
		for (const geometry of shapes.keys()) {
			const shape = batchable(geometry)
			shapes.set(geometry, batch.addGeometry(shape))
		}
		meshes.forEach((source) => {
			const instance = batch.addInstance(shapes.get(source.geometry))
			batch.setMatrixAt(instance, source.matrixWorld)
			batch.setVisibleAt(instance, isShown(source))
			tinted.push({ source, instance, at: source.matrixWorld.clone() })
		})
		// Each instance follows its mesh as it is drawn, as a copy does
		const draw = batch.onBeforeRender.bind(batch)
		batch.onBeforeRender = (...args) => {
			for (const entry of tinted) {
				if (!entry.at.equals(entry.source.matrixWorld)) {
					entry.at.copy(entry.source.matrixWorld)
					batch.setMatrixAt(entry.instance, entry.at)
				}
			}
			draw(...args)
		}
	}

	/**
	 * @param {THREE.Mesh[]} meshes - More meshes than MAX_TINTED
	 * @return {boolean} Whether they fit in a batch, which is then drawn
	 */
	const showBatch = (meshes) => {
		const shapes = new Map()
		let points = 0
		let corners = 0
		for (const mesh of meshes) {
			if (!shapes.has(mesh.geometry)) {
				const count = mesh.geometry.getAttribute('position')?.count ?? 0
				shapes.set(mesh.geometry, null)
				points += count
				corners += mesh.geometry.index ? mesh.geometry.index.count : count
			}
		}
		if (points === 0 || points * 12 + corners * 4 > maxBatchedBytes) {
			return false
		}
		try {
			batch = new BatchedMesh(meshes.length, points, corners, material)
			fillBatch(meshes, shapes)
		} catch (error) {
			// A shape the batch will not take: the part still gets its box
			logger.warn('partHighlight', 'Could not batch the tint; drawing a box', error)
			batch?.dispose()
			batch = null
			tinted = []
			return false
		}
		group.add(batch)
		return true
	}

	/**
	 * @param {THREE.Mesh[]} meshes - A part too large to batch
	 */
	const showBox = (meshes) => {
		outline = new Box3Helper(boxAround(meshes), material.color)
		outline.name = 'parts-highlight-box'
		outline.userData.tdvHelper = true
		outline.raycast = () => {}
		// An empty box is not drawn where it was last, nor as a cube at the origin
		outline.visible = !outline.box.isEmpty()
		meshes.forEach((source) => tinted.push({ source }))
		group.add(outline)
	}

	return {
		/**
		 * Tint these meshes, and nothing else.
		 *
		 * @param {THREE.Object3D[]} nodes - The meshes of the chosen part
		 * @return {number} How many were tinted
		 */
		show(nodes) {
			clear()
			if (!material) {
				material = new MeshBasicMaterial({
					color: accentColour(),
					transparent: true,
					opacity: OPACITY,
					depthWrite: false,
					// Over the surface it covers, not fighting it
					polygonOffset: true,
					polygonOffsetFactor: -2,
					polygonOffsetUnits: -2,
					side: DoubleSide,
				})
			}
			material.color.copy(accentColour())
			// What a drawing's colour has on other levels is under the one that is the part
			const drawn = nodes.flatMap((node) => [node, ...node.children.filter(isWithPart)])
			const meshes = drawn.filter((node) => node.isMesh && !node.isSkinnedMesh && !node.isInstancedMesh && node.geometry?.getAttribute('position'))
			if (meshes.length > MAX_TINTED) {
				if (!showBatch(meshes)) {
					showBox(meshes)
				}
				scene.add(group)
				return tinted.length
			}
			meshes
				.forEach((source) => {
					const overlay = new Mesh(source.geometry, material)
					overlay.name = 'parts-highlight-mesh'
					overlay.userData.tdvHelper = true
					overlay.matrixAutoUpdate = false
					// Copied from the part as each frame is drawn, not recomputed from a parent
					overlay.matrixWorldAutoUpdate = false
					overlay.matrixWorld.copy(source.matrixWorld)
					overlay.frustumCulled = false
					// A drawing's fills are painted level by level: over its own, under the next
					overlay.renderOrder = Math.max(1, source.renderOrder)
					overlay.raycast = () => {}
					overlay.onBeforeRender = () => {
						overlay.matrixWorld.copy(source.matrixWorld)
					}
					overlay.visible = isShown(source)
					group.add(overlay)
					tinted.push({ overlay, source })
				})
			if (tinted.length > 0) {
				scene.add(group)
			}
			return tinted.length
		},

		/** Hide the tint of a part that has been hidden, and show it again with the part. */
		refresh() {
			if (batch) {
				tinted.forEach(({ source, instance }) => batch.setVisibleAt(instance, isShown(source)))
			} else if (outline) {
				outline.box.copy(boxAround(tinted.map(({ source }) => source)))
				outline.visible = !outline.box.isEmpty()
			} else {
				tinted.forEach(({ overlay, source }) => {
					overlay.visible = isShown(source)
				})
			}
		},

		/** @return {number} How many meshes are tinted */
		get count() {
			return tinted.length
		},

		clear,

		dispose() {
			clear()
			material?.dispose()
			material = null
		},
	}
}
