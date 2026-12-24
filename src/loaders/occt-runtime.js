import * as THREE from 'three'
import { flatMesh } from '../cad/occtReader.js'
import { rememberFaces } from './brepFaces.js'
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
 */

/**
 * @return {Promise<object>} the emscripten module with Read*File methods, whose glue is
 *   loaded here only where the file isn't read in a worker (see src/cad/readCad.js)
 */
export async function getOcct() {
	const occt = await import('../cad/occtModule.js')
	return occt.getOcct()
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
 * @param {object} result - The OCCT result JSON, or readOcct's, whose meshes are flat already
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
 * @param {object} occMesh - A mesh as OCCT returns it, or as flatMesh makes it
 * @param {number} index - Its place among the result's meshes
 * @param {string} loaderName - For log scoping
 * @param {(colour: ?number[]) => THREE.Material} materialOf - The material of a colour
 * @return {?THREE.Mesh} The mesh, or null when it has no points
 */
function buildMesh(occMesh, index, loaderName, materialOf) {
	const flat = occMesh.runs ? occMesh : flatMesh(occMesh)
	if (!flat.position) {
		logger.warn(loaderName, `Mesh #${index} has no position data; skipping`)
		return null
	}

	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(flat.position, 3))
	if (flat.normal) {
		geometry.setAttribute('normal', new THREE.BufferAttribute(flat.normal, 3))
	}
	if (flat.index) {
		geometry.setIndex(new THREE.BufferAttribute(flat.index, 1))
	}
	if (flat.runs.length > 1) {
		let start = 0
		flat.runs.forEach(({ count }, i) => {
			geometry.addGroup(start, count, i)
			start += count
		})
	}
	if (!flat.normal) geometry.computeVertexNormals()
	geometry.computeBoundingBox()
	rememberFaces(geometry, flat.faceOf)

	const drawn = flat.runs.map((run) => materialOf(run.colour))
	const mesh = new THREE.Mesh(geometry, drawn.length === 1 ? drawn[0] : drawn)
	mesh.name = flat.name || `Mesh_${index}`
	return mesh
}
