/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Draws the edges of a model over its shading.
 *
 * Nothing on the model changes, and nothing is put under it: the lines are a group of their
 * own in the scene, so exports, statistics, Print check, Parts, thumbnails, picking and
 * measuring, which read the model, never meet them. Each mesh's lines share what places and
 * shapes the mesh: its world matrix, its vertices, and the bones, morph targets or copies it
 * is drawn with. So they are on it wherever a tool or an animation moves it.
 */

import { BufferGeometry, BufferAttribute, Group, LineSegments, MeshBasicMaterial } from 'three'
import { findEdges } from './findEdges.js'
import { outlinedMeshes, withinEdgeLimits } from './outlinedMeshes.js'
import { brightness, lightIn, looksDark, mainMaterialIndex } from './surfaceTone.js'

const DARK_LINE = '#16181c'
const LIGHT_LINE = '#b4b9c2'
/** How much nearer to the camera a line is drawn than the surface it lies in, by its distance */
const NEARER = 0.001

/**
 * The lines' material. Of a mesh's kind, whose shader moves vertices by bones, as the one
 * for lines does not.
 *
 * @param {string} colour - Its colour
 * @return {MeshBasicMaterial} The material
 */
function lineMaterial(colour) {
	const material = new MeshBasicMaterial({ color: colour, toneMapped: false })
	// Along the line of sight, so it stays where it is on the screen; the cross-section cuts
	// it where it really is
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
	vec4 nearer = mvPosition;
	if (projectionMatrix[2][3] == 0.0) {
		nearer.z += ${NEARER.toFixed(4)} * 2.0 / projectionMatrix[1][1];
	} else {
		nearer.xyz *= ${(1 - NEARER).toFixed(4)};
	}
	gl_Position = projectionMatrix * nearer;`)
	}
	material.customProgramCacheKey = () => 'tdv-edges'
	return material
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
 * @param {THREE.Mesh} mesh - A mesh
 * @param {Uint32Array} lines - Pairs of its vertices
 * @param {THREE.Material} material - What they are drawn with
 * @return {LineSegments} The lines, moving with it
 */
function linesOn(mesh, lines, material) {
	const { geometry: shape } = mesh
	const geometry = new BufferGeometry()
	for (const name of ['position', 'skinIndex', 'skinWeight']) {
		if (shape.attributes[name]) {
			geometry.setAttribute(name, shape.attributes[name])
		}
	}
	geometry.setIndex(new BufferAttribute(lines, 1))
	if (shape.morphAttributes.position) {
		geometry.morphAttributes.position = shape.morphAttributes.position
		geometry.morphTargetsRelative = shape.morphTargetsRelative
	}

	const object = new LineSegments(geometry, material)
	object.name = 'model-edges-lines'
	object.userData.tdvHelper = true
	object.raycast = () => {}
	object.matrixAutoUpdate = false
	object.matrixWorldAutoUpdate = false
	object.matrixWorld = mesh.matrixWorld
	object.morphTargetInfluences = mesh.morphTargetInfluences
	// A mesh isolated around a part inside it stays `visible`, on a layer that is not drawn
	object.layers = mesh.layers
	// three.js draws anything with these as it does the mesh: posed, or once for each copy
	if (mesh.isSkinnedMesh) {
		const { skeleton, bindMode, bindMatrix, bindMatrixInverse } = mesh
		Object.assign(object, { isSkinnedMesh: true, skeleton, bindMode, bindMatrix, bindMatrixInverse })
	}
	if (mesh.isInstancedMesh) {
		Object.assign(object, { isInstancedMesh: true, instanceMatrix: mesh.instanceMatrix, instanceColor: null, morphTexture: null })
	}
	// Posed or repeated, it is not where its vertices say
	object.frustumCulled = mesh.frustumCulled && !mesh.isSkinnedMesh && !mesh.isInstancedMesh && !mesh.morphTargetInfluences
	return object
}

/**
 * Draw a model's edges, until told to stop.
 *
 * @param {THREE.Scene} scene - The scene the model is in
 * @param {THREE.Object3D} root - The model
 * @param {object} options - Options
 * @param {AbortSignal} options.signal - Ends the search for them, and takes them away
 * @param {{triangles: number, meshes: number}} [options.limits] - The largest model that gets
 *   them (outlinedMeshes.js)
 * @return {Promise<boolean>} Settled once they are drawn; false for a model too large, or
 *   when stopped before
 */
export async function drawModelEdges(scene, root, { signal, limits }) {
	const meshes = outlinedMeshes(root)
	if (signal.aborted || meshes.length === 0 || !withinEdgeLimits(meshes, limits)) {
		return false
	}
	const ofShape = new Map()
	for (const mesh of meshes) {
		ofShape.set(mesh.geometry, [...(ofShape.get(mesh.geometry) ?? []), mesh])
	}

	const dark = lineMaterial(DARK_LINE)
	const light = lineMaterial(LIGHT_LINE)
	const drawn = []
	const group = new Group()
	group.name = 'model-edges'
	group.userData.tdvHelper = true
	group.matrixAutoUpdate = false
	// The renderer asks this of everything in the scene before each frame, whichever tool
	// draws it: what the model looks like now is followed here
	group.updateMatrixWorld = () => {
		const behind = scene.background?.isColor ? brightness(scene.background) : 1
		const lit = lightIn(scene)
		for (const { object, mesh, main } of drawn) {
			object.visible = isShown(mesh)
			const shown = Array.isArray(mesh.material) ? mesh.material[main] ?? mesh.material[0] : mesh.material
			object.material = looksDark(shown, lit, behind) ? light : dark
			if (mesh.isInstancedMesh) {
				object.count = mesh.count
			}
		}
	}
	scene.add(group)
	signal.addEventListener('abort', () => {
		group.removeFromParent()
		for (const { object: { geometry } } of drawn) {
			// Disposing frees the GPU's copy of every attribute still attached, and these are the model's
			Object.keys(geometry.attributes).forEach((name) => geometry.deleteAttribute(name))
			geometry.dispose()
		}
		dark.dispose()
		light.dispose()
	}, { once: true })

	try {
		await findEdges([...ofShape.keys()], signal, (geometry, lines) => {
			if (lines.length === 0) {
				return
			}
			const main = mainMaterialIndex(geometry)
			for (const mesh of ofShape.get(geometry)) {
				const object = linesOn(mesh, lines, dark)
				drawn.push({ object, mesh, main })
				group.add(object)
			}
		})
	} catch (error) {
		if (signal.aborted) {
			return false
		}
		throw error
	}
	return true
}
