/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A model's meshes as the viewer draws them, for code that reads their triangles.
 *
 * A mesh's geometry is not always what is on screen. Bones and morph targets move its
 * vertices as it is drawn, an InstancedMesh draws it many times, and a transform that
 * mirrors it (a part modelled once and used left and right) turns every face inside out,
 * which three.js makes up for by drawing the other side. three's STL, OBJ, PLY and USDZ
 * exporters and Print check's measurements read the plain arrays, so they are given
 * ordinary meshes standing in for those: posed, one for each copy, with faces that point out.
 *
 * The model itself is never changed, and a mesh that needs none of this stands for itself.
 *
 * Plain module, no Vue and no DOM.
 */

import { BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Group, Matrix4, Mesh, Vector3 } from 'three'

/**
 * Whether drawing a mesh moves its vertices.
 *
 * @param {THREE.Mesh} mesh - The mesh
 * @return {{skinned: boolean, morphed: boolean}} By its bones, and by its morph targets
 */
function movedBy(mesh) {
	const { attributes, morphAttributes } = mesh.geometry
	return {
		skinned: Boolean(mesh.isSkinnedMesh && mesh.skeleton?.bones?.length && attributes.skinIndex && attributes.skinWeight),
		morphed: Boolean(morphAttributes?.position?.length && mesh.morphTargetInfluences?.some((weight) => weight !== 0)),
	}
}

/**
 * A mesh's geometry in the pose it is drawn in, in the mesh's own space.
 *
 * @param {THREE.Mesh} mesh - The mesh, world matrices up to date
 * @return {THREE.BufferGeometry} Its own geometry when nothing moves its vertices; otherwise a
 *   new one, with the vertices and normals moved and everything else shared
 */
export function posedGeometry(mesh) {
	const { geometry } = mesh
	const { skinned, morphed } = movedBy(mesh)
	if (!skinned && !morphed) {
		return geometry
	}
	// An attached skin undoes the mesh's own transform, by an inverse three.js brings up to
	// date only as it draws: the matrices may have been set since, as an export does
	const drawnInverse = skinned && mesh.bindMode === 'attached' ? mesh.bindMatrixInverse.clone() : null
	if (drawnInverse) {
		mesh.bindMatrixInverse.copy(mesh.matrixWorld).invert()
	}
	const posed = new BufferGeometry()
	try {
		const vector = new Vector3()
		for (const [name, attribute] of Object.entries(geometry.attributes)) {
			if (name === 'skinIndex' || name === 'skinWeight' || name === 'tangent') {
				continue
			}
			if (name !== 'position' && name !== 'normal') {
				posed.setAttribute(name, attribute)
				continue
			}
			const moved = new Float32Array(attribute.count * 3)
			for (let i = 0; i < attribute.count; i++) {
				mesh.getVertexAttribute(name, i, vector)
				if (name === 'normal') {
					vector.normalize()
				}
				vector.toArray(moved, i * 3)
			}
			posed.setAttribute(name, new Float32BufferAttribute(moved, 3))
		}
	} finally {
		if (drawnInverse) {
			mesh.bindMatrixInverse.copy(drawnInverse)
		}
	}
	posed.setIndex(geometry.index)
	geometry.groups.forEach(({ start, count, materialIndex }) => posed.addGroup(start, count, materialIndex))
	return posed
}

/**
 * Triangles with two corners swapped, so each faces the other way.
 *
 * @param {?{count: number, getX: function(number): number}} index - The geometry's index, or null
 * @param {number} vertexCount - How many vertices it has
 * @return {Uint32Array} Three vertex indices per triangle
 */
function turnedIndex(index, vertexCount) {
	const triangles = Math.floor((index ? index.count : vertexCount) / 3)
	const turned = new Uint32Array(triangles * 3)
	const at = (i) => (index ? index.getX(i) : i)
	for (let i = 0; i < turned.length; i += 3) {
		turned[i] = at(i)
		turned[i + 1] = at(i + 2)
		turned[i + 2] = at(i + 1)
	}
	return turned
}

/**
 * A geometry with its faces turned, sharing its vertices.
 *
 * @param {THREE.BufferGeometry} geometry - The geometry, which stays as it is
 * @return {THREE.BufferGeometry} The turned one
 */
function turnedGeometry(geometry) {
	const turned = new BufferGeometry()
	for (const [name, attribute] of Object.entries(geometry.attributes)) {
		turned.setAttribute(name, attribute)
	}
	turned.setIndex(new BufferAttribute(turnedIndex(geometry.index, geometry.attributes.position.count), 1))
	geometry.groups.forEach(({ start, count, materialIndex }) => turned.addGroup(start, count, materialIndex))
	return turned
}

/**
 * The transforms an InstancedMesh draws its copies with, or the one of any other mesh.
 *
 * @param {THREE.Object3D} object - A mesh, or any other object
 * @return {Array<?THREE.Matrix4>} One per copy, within the mesh; null for a mesh drawn once
 */
export function copiesOf(object) {
	if (!object.isInstancedMesh) {
		return [null]
	}
	return Array.from({ length: object.count }, (_, i) => {
		const matrix = new Matrix4()
		object.getMatrixAt(i, matrix)
		return matrix
	})
}

/**
 * One thing an object draws, for code that measures the model and draws over it: which
 * geometry, and where. Its place is worked out anew each time (`placeOf`), as the model moves.
 *
 * @typedef {object} DrawnPart
 * @property {THREE.Object3D} object - The mesh, or any other object
 * @property {THREE.BufferGeometry} geometry - What it draws: a mesh's in its pose, shared by
 *   its copies
 * @property {?THREE.Matrix4} copy - The copy's transform within the mesh; null for one drawn once
 * @property {number} copyIndex - Which copy, 0 for one drawn once
 */

/**
 * What an object draws: one part, or one for each copy of an InstancedMesh.
 *
 * @param {THREE.Object3D} object - The object, world matrices up to date
 * @return {DrawnPart[]} Its parts
 */
export function drawnParts(object) {
	const geometry = object.isMesh ? posedGeometry(object) : object.geometry
	return copiesOf(object).map((copy, copyIndex) => ({ object, geometry, copy, copyIndex }))
}

/**
 * Where a part is now.
 *
 * @param {DrawnPart} part - The part, its object's world matrix up to date
 * @return {THREE.Matrix4} A world matrix of its own
 */
export function placeOf({ object, copy }) {
	return copy ? new Matrix4().multiplyMatrices(object.matrixWorld, copy) : object.matrixWorld.clone()
}

/**
 * A part's geometry as plain arrays, its vertices moved by a matrix, its faces pointing out
 * where that leaves them.
 *
 * @param {DrawnPart} part - A mesh's part
 * @param {THREE.Matrix4} matrix - Where its vertices go
 * @return {{positions: Float32Array, index: ?(Uint16Array|Uint32Array)}} Arrays of its own; no
 *   index for one triangle per three vertices
 */
export function placedSurface({ geometry }, matrix) {
	const attribute = geometry.attributes.position
	const positions = new Float32Array(attribute.count * 3)
	const vertex = new Vector3()
	for (let i = 0; i < attribute.count; i++) {
		vertex.fromBufferAttribute(attribute, i).applyMatrix4(matrix).toArray(positions, i * 3)
	}
	const index = matrix.determinant() < 0 ? turnedIndex(geometry.index, attribute.count) : (geometry.index?.array.slice() ?? null)
	return { positions, index }
}

/**
 * A copy's own colour, on its own copies of the materials.
 *
 * @param {THREE.InstancedMesh} mesh - The mesh
 * @param {number} i - Which copy
 * @return {THREE.Material|THREE.Material[]} The mesh's material when its copies have no colours
 */
function copyMaterial(mesh, i) {
	if (!mesh.instanceColor) {
		return mesh.material
	}
	const colour = new Color()
	mesh.getColorAt(i, colour)
	const tinted = (material) => {
		if (!material?.color) {
			return material
		}
		const own = material.clone()
		own.color.multiply(colour)
		return own
	}
	return Array.isArray(mesh.material) ? mesh.material.map(tinted) : tinted(mesh.material)
}

/**
 * The ordinary meshes that stand for one mesh as it is drawn.
 *
 * @param {THREE.Mesh} mesh - The mesh, world matrices up to date
 * @param {object} [options] - Options
 * @param {boolean} [options.faceOut] - Turn the faces of a mirrored copy, so they point out
 *   once its matrix is applied; off for a reader that does so itself
 * @return {THREE.Mesh[]} The mesh itself when it is drawn as its geometry has it; otherwise
 *   new ones, one for each copy, with their own `matrixWorld` and, within the mesh, `matrix`
 */
export function drawnMeshes(mesh, { faceOut = true } = {}) {
	if (!mesh.geometry?.attributes?.position) {
		return [mesh]
	}
	const geometry = posedGeometry(mesh)
	const mirrored = (matrix) => faceOut && matrix.determinant() < 0
	if (geometry === mesh.geometry && !mesh.isInstancedMesh && !mirrored(mesh.matrixWorld)) {
		return [mesh]
	}
	let turned = null
	return copiesOf(mesh).map((copy, i) => {
		const drawn = new Mesh(geometry, copy ? copyMaterial(mesh, i) : mesh.material)
		drawn.name = copy && mesh.name ? `${mesh.name} ${i + 1}` : mesh.name
		drawn.visible = mesh.visible
		drawn.matrixAutoUpdate = false
		if (copy) {
			drawn.matrix.copy(copy)
			drawn.matrixWorld.multiplyMatrices(mesh.matrixWorld, copy)
		} else {
			drawn.matrixWorld.copy(mesh.matrixWorld)
		}
		if (mirrored(drawn.matrixWorld)) {
			turned ??= turnedGeometry(geometry)
			drawn.geometry = turned
		}
		return drawn
	})
}

/**
 * A model as three's STL, OBJ and PLY exporters walk it: they read only `traverse` and each
 * object's own geometry, material, name and world matrix. Made for one synchronous call,
 * with the world matrices as they are to be written.
 *
 * @param {{traverse: function(function(THREE.Object3D): void): void}} model - The model, or
 *   anything else that can be walked
 * @return {{traverse: function(function(THREE.Object3D): void): void}} The model itself when
 *   every mesh in it stands for itself
 */
export function drawnModel(model) {
	const nodes = []
	let same = true
	model.traverse((node) => {
		const drawn = node.isMesh ? drawnMeshes(node) : [node]
		same &&= drawn.length === 1 && drawn[0] === node
		drawn.forEach((mesh) => nodes.push(mesh))
	})
	return same ? model : { traverse: (callback) => nodes.forEach(callback) }
}

/**
 * A model as three's USDZ exporter walks it: node by node, each with its matrix in the one
 * above it. Mirrored meshes are left as they are: the file keeps the mirroring matrix, and
 * its reader turns the faces as three.js does.
 *
 * @param {THREE.Object3D} node - The model, or a node of it, matrices up to date
 * @return {THREE.Object3D} It, when every mesh under it stands for itself; otherwise a node
 *   in its place, over the parts that need no stand-in, which stay children of the model
 */
export function drawnTree(node) {
	const children = node.children.map(drawnTree)
	const drawn = node.isMesh ? drawnMeshes(node, { faceOut: false }) : [node]
	const same = drawn.length === 1 && drawn[0] === node
	if (same && children.every((child, i) => child === node.children[i])) {
		return node
	}
	let standIn
	if (node.isInstancedMesh) {
		standIn = new Group()
		children.unshift(...drawn)
	} else if (node.isMesh) {
		standIn = same ? new Mesh(node.geometry, node.material) : drawn[0]
	} else {
		standIn = new Group()
	}
	standIn.name = node.name
	standIn.visible = node.visible
	standIn.matrixAutoUpdate = false
	standIn.matrix.copy(node.matrix)
	standIn.matrixWorld.copy(node.matrixWorld)
	// Listed for the exporter only, as in usdz.js: no part is moved out of the model
	standIn.children = children
	return standIn
}
