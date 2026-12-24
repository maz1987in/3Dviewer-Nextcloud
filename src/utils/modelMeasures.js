/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What a loaded model is made of, counted off its scene graph: materials, textures,
 * vertices, faces, and a mesh's surface area, volume and watertightness. Shared by the
 * viewer's statistics panel (useModelStats) and by the measurement the Files sidebar's
 * "3D" tab stores (stats/extractStats.js), which also runs in the thumbnail worker, so
 * this is a plain module: no Vue and no DOM.
 */

import * as THREE from 'three'
import { holdsDrafting, isDrafting } from '../drawings/drawing.js'
import { edgeReport } from '../printCheck/closedMesh.js'
import { surfacePart } from '../printCheck/surfaceMeasures.js'
import { copiesOf, posedGeometry } from './drawnMeshes.js'

// Skip watertightness detection above this triangle count per mesh (it is counted on the
// page's own thread as a model opens)
export const WATERTIGHT_MAX_TRIANGLES = 500000
// How many triangles the area of a mesh's unevenly scaled copies is worked out from, in all,
// as this runs there too
const COPIES_MAX_TRIANGLES = 1000000

/**
 * Whether an object of the scene graph is there for something else than the model's shape: a
 * splat's invisible bounds box (splats/loadSplat.js), or the text, dimensions and points lying
 * in a model that came from a DXF (drawings/buildDrawing.js).
 *
 * @param {THREE.Object3D} child - An object of a model
 * @return {boolean} True for one that is not measured
 */
export function isNotMeasured(child) {
	return Boolean(child.userData?.tdvBoundsProxy || isDrafting(child))
}

/**
 * @param {THREE.Object3D} root - A model
 * @return {THREE.Box3} Its extent in the world, without the text, dimensions and points that
 *   lie in one from a DXF
 */
export function measuredBox(root) {
	const box = new THREE.Box3()
	if (!holdsDrafting(root)) {
		return box.setFromObject(root)
	}
	root.traverse((child) => {
		if (child.geometry && !isDrafting(child)) {
			box.expandByObject(child)
		}
	})
	return box
}

/**
 * Get unique materials from a 3D object
 * @param {THREE.Object3D} object3D - Object to analyze
 * @return {Array} Array of unique materials
 */
export const getMaterials = (object3D) => {
	const materials = new Map()

	object3D.traverse((child) => {
		// A splat's invisible bounds box (splats/loadSplat.js) is no part of the model
		if (child.isMesh && child.material && !child.userData?.tdvBoundsProxy) {
			const mats = Array.isArray(child.material) ? child.material : [child.material]
			mats.forEach((mat) => {
				if (!materials.has(mat.uuid)) {
					materials.set(mat.uuid, {
						uuid: mat.uuid,
						name: mat.name || 'Unnamed',
						type: mat.type || 'Unknown',
					})
				}
			})
		}
	})

	return Array.from(materials.values())
}

/**
 * Get textures and calculate memory usage
 * @param {THREE.Object3D} object3D - Object to analyze
 * @return {object} Texture information
 */
export const getTextures = (object3D) => {
	const textures = new Map()
	let totalMemory = 0
	let pendingCount = 0
	let missingCount = 0

	object3D.traverse((child) => {
		if (child.material && !child.userData?.tdvBoundsProxy) {
			const mats = Array.isArray(child.material) ? child.material : [child.material]
			mats.forEach((mat) => {
				// Check all material properties for textures
				Object.keys(mat).forEach((key) => {
					const value = mat[key]
					if (value && value.isTexture) {
						if (!textures.has(value.uuid)) {
							// Read real image dimensions. Loaders sometimes attach a
							// Texture with no image, or with an Image element that
							// failed to load, when a referenced file is missing (e.g.
							// FBX pointing to texture.png that isn't shipped alongside
							// the .fbx). Distinguish that from an image that is
							// genuinely mid-decode so the UI can say "missing" vs
							// "loading…" instead of reporting a fake 0 MB.
							const img = value.image
							const rawW = img?.width ?? 0
							const rawH = img?.height ?? 0
							const imageLoaded = rawW >= 4 && rawH >= 4
							// Multiple ways a reference "didn't resolve":
							// - no image attached at all
							// - HTMLImageElement without any src assigned
							// - HTMLImageElement that finished loading with naturalWidth 0 (broken image)
							// - 1×1 placeholder (our FBX loader substitutes a 1px base64
							//   PNG when a referenced texture file is missing). We can't
							//   distinguish this from a legit 1-pixel texture, but those
							//   essentially never ship in real models.
							const isHtmlImg = typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement
							const isPlaceholder = (rawW === 1 && rawH === 1)
								|| (img?.naturalWidth === 1 && img?.naturalHeight === 1)
							const isMissing = !img
								|| (isHtmlImg && !img.src)
								|| (isHtmlImg && img.complete && img.naturalWidth === 0)
								|| isPlaceholder
							const memory = imageLoaded ? rawW * rawH * 4 : 0 // RGBA bytes

							textures.set(value.uuid, {
								uuid: value.uuid,
								name: value.name || key,
								width: rawW || null,
								height: rawH || null,
								memory,
								pending: !imageLoaded && !isMissing,
								missing: isMissing,
							})

							if (imageLoaded) totalMemory += memory
							else if (isMissing) missingCount++
							else pendingCount++
						}
					}
				})
			})
		}
	})

	return {
		textures: Array.from(textures.values()),
		count: textures.size,
		pendingCount,
		missingCount,
		memoryBytes: totalMemory,
		memoryMB: totalMemory / (1024 * 1024),
	}
}

/**
 * Get geometry statistics
 * @param {THREE.Object3D} object3D - Object to analyze
 * @return {object} Geometry statistics
 */
export const getGeometryStats = (object3D) => {
	let vertices = 0
	let faces = 0
	let meshes = 0
	let points = 0

	object3D.traverse((child) => {
		if (isNotMeasured(child)) {
			// Measured for its extent, never counted
		} else if (child.isPoints) {
			// A scan: points, never faces
			points += child.geometry?.attributes.position?.count ?? 0
		} else if (child.isMesh) {
			meshes++
			if (child.geometry) {
				// Every copy drawn counts, as it does in the bounding box
				const copies = child.isInstancedMesh ? child.count : 1

				// Count vertices
				if (child.geometry.attributes.position) {
					vertices += child.geometry.attributes.position.count * copies
				}

				// Count faces
				if (child.geometry.index) {
					faces += child.geometry.index.count / 3 * copies
				} else if (child.geometry.attributes.position) {
					faces += child.geometry.attributes.position.count / 3 * copies
				}
			}
		} else if (child.isLine) {
			// Count G-code or other line segments
			if (child.geometry && child.geometry.attributes.position) {
				vertices += child.geometry.attributes.position.count
			}
		}
	})

	return {
		vertices,
		faces: Math.floor(faces),
		meshes,
		points,
	}
}

/**
 * @param {THREE.BufferGeometry} geometry - A geometry
 * @return {number} Its whole triangles, as they are drawn: a file can end in the middle of one
 */
const wholeTriangles = (geometry) => Math.floor((geometry.index ?? geometry.attributes.position).count / 3)

/**
 * The area of a geometry's triangles, and the volume they enclose, once a matrix has moved them.
 *
 * @param {THREE.BufferGeometry} geometry - The geometry
 * @param {THREE.Matrix4} matrix - Where its vertices go
 * @param {number} [step] - Take one triangle in so many
 * @return {{area: number, volume: number}} The two; the volume comes out negative for a mirrored one
 */
function measureTriangles(geometry, matrix, step = 1) {
	const pos = geometry.attributes.position
	const index = geometry.index
	const triCount = wholeTriangles(geometry)
	const vA = new THREE.Vector3()
	const vB = new THREE.Vector3()
	const vC = new THREE.Vector3()
	const ab = new THREE.Vector3()
	const ac = new THREE.Vector3()
	const cross = new THREE.Vector3()
	let area = 0
	let volume = 0

	for (let i = 0; i < triCount; i += step) {
		let iA, iB, iC
		if (index) {
			iA = index.getX(i * 3)
			iB = index.getX(i * 3 + 1)
			iC = index.getX(i * 3 + 2)
		} else {
			iA = i * 3
			iB = i * 3 + 1
			iC = i * 3 + 2
		}

		vA.fromBufferAttribute(pos, iA)
		vB.fromBufferAttribute(pos, iB)
		vC.fromBufferAttribute(pos, iC)
		vA.applyMatrix4(matrix)
		vB.applyMatrix4(matrix)
		vC.applyMatrix4(matrix)

		ab.subVectors(vB, vA)
		ac.subVectors(vC, vA)
		area += ab.cross(ac).length() * 0.5

		cross.crossVectors(vB, vC)
		volume += vA.dot(cross) / 6
	}
	return { area, volume }
}

/**
 * How much larger a matrix makes every area, when it scales all directions alike.
 *
 * @param {THREE.Matrix4} matrix - The matrix
 * @return {?number} The scale squared; null when some directions are scaled more than others
 */
function evenScaleSquared(matrix) {
	const [x, y, z] = [0, 1, 2].map((axis) => new THREE.Vector3().setFromMatrixColumn(matrix, axis))
	const squared = x.lengthSq()
	const off = [y.lengthSq() - squared, z.lengthSq() - squared, x.dot(y), y.dot(z), z.dot(x)]
	// The matrices of an InstancedMesh are float32
	return off.every((value) => Math.abs(value) <= squared * 1e-5) ? squared : null
}

/**
 * The area and volume of every copy of a geometry together. It is measured once and each
 * copy's worked out from its matrix, as a model may hold thousands. Only the area of an
 * unevenly scaled copy needs the triangles again: all of them, or evenly spread ones when
 * they are too many in all.
 *
 * @param {THREE.BufferGeometry} geometry - The geometry
 * @param {THREE.Matrix4[]} matrices - Where each copy is
 * @return {{area: number, volume: number}} The two
 */
function measureCopies(geometry, matrices) {
	const own = new THREE.Matrix4()
	const base = measureTriangles(geometry, own)
	const scales = matrices.map(evenScaleSquared)
	const uneven = scales.filter((scale) => scale === null).length
	const step = Math.max(1, Math.ceil(uneven * wholeTriangles(geometry) / COPIES_MAX_TRIANGLES))
	const sampled = uneven && step > 1 ? measureTriangles(geometry, own, step).area : base.area
	let area = 0
	let volume = 0
	matrices.forEach((matrix, i) => {
		volume += Math.abs(matrix.determinant() * base.volume)
		if (scales[i] !== null) {
			area += base.area * scales[i]
		} else if (sampled > 0) {
			area += measureTriangles(geometry, matrix, step).area * base.area / sampled
		}
	})
	return { area, volume }
}

/**
 * Compute surface area, volume, and watertightness for a single mesh, as it is drawn: in
 * its pose, and every copy an InstancedMesh draws.
 * Volume uses the signed tetrahedra method (divergence theorem);
 * watertightness counts the faces at each edge of indexed geometry, as Print check does:
 * corners in the same place are one, however many times the file stores them.
 * @param {THREE.Mesh} mesh - Mesh to analyze
 * @return {object} { surfaceArea, volume, watertight, boundaryEdges, nonManifoldEdges }
 */
export const computeMeshStats = (mesh) => {
	const result = {
		surfaceArea: 0,
		volume: 0,
		watertight: null, // null = unknown (non-indexed or too large)
		boundaryEdges: 0,
		nonManifoldEdges: 0,
	}

	if (!mesh.geometry?.attributes?.position) return result

	mesh.updateWorldMatrix(true, false)
	const geo = posedGeometry(mesh)

	const { area, volume } = mesh.isInstancedMesh
		? measureCopies(geo, copiesOf(mesh).map((copy) => copy.premultiply(mesh.matrixWorld)))
		: measureTriangles(geo, mesh.matrixWorld)
	result.surfaceArea = area
	// A mirrored mesh's comes out negative
	result.volume = Math.abs(volume)

	// Only meaningful for indexed geometry, and only counted below the size cap
	if (geo.index && wholeTriangles(geo) <= WATERTIGHT_MAX_TRIANGLES) {
		const { boundaryEdges, nonManifoldEdges, closed } = edgeReport(surfacePart({ isMesh: true, geometry: geo }))
		result.boundaryEdges = boundaryEdges
		result.nonManifoldEdges = nonManifoldEdges
		result.watertight = closed
	}

	return result
}
