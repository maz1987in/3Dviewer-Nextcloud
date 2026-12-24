import * as THREE from 'three'
import occtimportjs from 'occt-import-js'
import { appAssetPath } from './appAssetPath.js'
import { faceOfVertices, rememberFaces } from './brepFaces.js'
import { trianglesByColour } from './occtColours.js'
import { noGeometry, unreadable } from '../utils/error-handler.js'
import { logger } from '../utils/logger.js'

/**
 * Shared OCCT (OpenCascade Technology) runtime for the STEP, IGES, BREP,
 * and FCSTD loaders.
 *
 * All four formats come from the same family of NURBS/B-Rep CAD files and
 * all four are handled by `occt-import-js` — Viktor Kovacs's purpose-built
 * emscripten port of OCCT's import + tessellation routines. Sharing one
 * module instance across loaders avoids re-downloading the 7 MB WASM for
 * each format.
 *
 * The module is fetched once on first call and the returned promise is
 * memoized, so subsequent loads reuse the same WASM instance.
 */

let modulePromise = null

/**
 * Resolve the occt-import-js module, loading its WASM from the app's
 * bundled `occt/` directory so air-gapped installs work. The directory is
 * resolved against the app's web root, which is `custom_apps/` rather than
 * `apps/` on an App Store install (#188).
 *
 * @return {Promise<object>} the emscripten module with Read*File methods
 */
export function getOcct() {
	if (!modulePromise) {
		modulePromise = occtimportjs({
			locateFile(name) {
				if (name.endsWith('.wasm')) {
					return appAssetPath('occt', name)
				}
				return name
			},
		})
	}
	return modulePromise
}

/**
 * Convert an occt-import-js result document into a THREE.Group.
 *
 * Schema (see https://github.com/kovacsv/occt-import-js#processing-the-result):
 *   result = { success, root: { name, meshes, children }, meshes: [Mesh] }
 *   Mesh  = { name, color?, attributes: { position: {array}, normal?: {array} },
 *             index: { array }, brep_faces: [{ first, last, color? }] }
 *
 * OCCT bakes node transforms into vertex positions during tessellation, so
 * we don't need to walk `root.children` — every mesh is pre-transformed to
 * world space. We do walk the tree to preserve the naming hierarchy on
 * THREE.Object3D, which lets future inspection tooling surface the CAD
 * assembly structure.
 *
 * @param {object} result - The OCCT result JSON
 * @param {string} loaderName - For log scoping
 * @param {string} format - The format's name, for what the person is told: STEP, IGES, BREP
 * @return {THREE.Group} root group
 */
export function buildGroupFromOccResult(result, loaderName, format) {
	if (!result || !result.success) {
		throw unreadable(format, 'OCCT reported import failure')
	}
	if (!Array.isArray(result.meshes) || result.meshes.length === 0) {
		throw noGeometry(format, 'OCCT returned no tessellated meshes')
	}

	// One material a colour, shared by every part and face of it
	const materials = new Map()
	const materialOf = (colour) => {
		const key = String(colour)
		if (!materials.has(key)) {
			materials.set(key, buildMaterial(colour))
		}
		return materials.get(key)
	}
	const meshes = result.meshes.map((m, i) => buildMesh(m, i, loaderName, materialOf))
	const root = new THREE.Group()
	root.name = result.root?.name || 'OCCT'
	attachNode(root, result.root, meshes)
	return root
}

/**
 * Recursively attach a node's meshes + children onto a THREE.Group.
 * @param parent
 * @param node
 * @param meshes
 */
function attachNode(parent, node, meshes) {
	if (!node) return

	// Attach this node's meshes directly (transforms are baked in).
	if (Array.isArray(node.meshes)) {
		for (const idx of node.meshes) {
			const m = meshes[idx]
			if (m) parent.add(m.clone()) // clone so the same mesh can appear in multiple nodes
		}
	}

	// Recurse into children as grouped sub-trees to preserve assembly names.
	if (Array.isArray(node.children)) {
		for (const child of node.children) {
			const childGroup = new THREE.Group()
			childGroup.name = child.name || 'Node'
			parent.add(childGroup)
			attachNode(childGroup, child, meshes)
		}
	}
}

/**
 * @param {?number[]} colour - Red, green and blue in 0..1, as OCCT gives them: linear
 *   already; null for the default grey
 * @return {THREE.Material} What a part of that colour is drawn with
 */
function buildMaterial(colour) {
	return new THREE.MeshStandardMaterial({
		color: colour ? new THREE.Color(colour[0], colour[1], colour[2]) : new THREE.Color(0x888888),
		metalness: 0.1,
		roughness: 0.8,
		side: THREE.DoubleSide,
	})
}

/**
 * @param {object} occMesh - A mesh as OCCT returns it
 * @param {number} index - Its place among the result's meshes
 * @param {string} loaderName - For log scoping
 * @param {(colour: ?number[]) => THREE.Material} materialOf - The material of a colour
 * @return {?THREE.Mesh} The mesh, or null when it has no points
 */
function buildMesh(occMesh, index, loaderName, materialOf) {
	const posArr = occMesh.attributes?.position?.array
	const idxArr = occMesh.index?.array
	if (!posArr || posArr.length === 0) {
		logger.warn(loaderName, `Mesh #${index} has no position data; skipping`)
		return null
	}

	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3))

	const normArr = occMesh.attributes?.normal?.array
	if (normArr && normArr.length === posArr.length) {
		geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3))
	}

	const runs = trianglesByColour(occMesh, idxArr ?? [])
	if (idxArr) {
		geometry.setIndex(runs.length === 1 ? runs[0].index : runs.flatMap((run) => run.index))
	}
	if (runs.length > 1) {
		let start = 0
		runs.forEach((run, i) => {
			geometry.addGroup(start, run.index.length, i)
			start += run.index.length
		})
	}
	if (!normArr) geometry.computeVertexNormals()
	geometry.computeBoundingBox()
	rememberFaces(geometry, faceOfVertices(occMesh, posArr.length / 3))

	const drawn = runs.map((run) => materialOf(run.colour))
	const mesh = new THREE.Mesh(geometry, drawn.length === 1 ? drawn[0] : drawn)
	mesh.name = occMesh.name || `Mesh_${index}`
	return mesh
}
