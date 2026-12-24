/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The points Compare's Align fits (compare/align.js): a mesh is sampled on its surface, each
 * triangle as often as its area says, so a CAD export's crowded fillets weigh no more than its
 * flat faces; a scan gives every n-th point. The points are in the model's root's own space,
 * whose units are its file's: the root's own placing (the loaders' rescale, the side-by-side
 * layout, a turn of a scan) is left out, so a fit is a matrix from one root's space into the
 * other's. A fixed seed gives the same points, so pressing Align twice fits the same way.
 */

import * as THREE from 'three'
import { isDrafting } from '../drawings/drawing.js'
import { isHelperMesh } from '../utils/modelScaleUtils.js'

/**
 * @param {number} seed - Any integer
 * @return {function(): number} Numbers from 0 up to 1 (mulberry32)
 */
function random(seed) {
	let s = seed >>> 0
	return () => {
		s = (s + 0x6d2b79f5) >>> 0
		let t = s
		t = Math.imul(t ^ (t >>> 15), t | 1)
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

const isOverlay = (object) => object.userData?.viewerOverlay || isHelperMesh(object) || isDrafting(object)

/**
 * @param {THREE.Object3D} root - The model
 * @param {number} count - How many points
 * @param {number} seed - Which random points, for a mesh
 * @return {Float32Array} xyz per point, in the root's space; none for a model with no
 *   triangles and no points
 */
export function samplePoints(root, count, seed) {
	return samplePointsWithNormals(root, count, seed).points
}

/**
 * The points, and for a mesh each point's triangle's unit normal, so a gap to the surface
 * can be measured along it rather than to the nearest other point.
 *
 * @param {THREE.Object3D} root - The model
 * @param {number} count - How many points
 * @param {number} seed - Which random points, for a mesh
 * @return {{points: Float32Array, normals: ?Float32Array}} xyz per point and per normal, in
 *   the root's space; no normals for a scan
 */
export function samplePointsWithNormals(root, count, seed) {
	root.updateMatrixWorld(true)
	const toRoot = root.matrixWorld.clone().invert()
	const meshes = []
	const clouds = []
	root.traverse((child) => {
		if (!child.geometry?.attributes?.position || isOverlay(child)) {
			return
		}
		if (child.isMesh) {
			meshes.push(child)
		} else if (child.isPoints) {
			clouds.push(child)
		}
	})
	if (meshes.length > 0) {
		return sampleSurface(meshes, toRoot, count, seed)
	}
	return { points: strideClouds(clouds, toRoot, count), normals: null }
}

/**
 * Points on the meshes' triangles, each triangle by its area.
 *
 * @param {THREE.Mesh[]} meshes - The meshes
 * @param {THREE.Matrix4} toRoot - From the world into the root's space
 * @param {number} count - How many points
 * @param {number} seed - Which random points
 * @return {{points: Float32Array, normals: Float32Array}} xyz per point, and its triangle's
 *   unit normal
 */
function sampleSurface(meshes, toRoot, count, seed) {
	// Every triangle's corners in the root's space, and the running total of their areas
	const parts = meshes.map((mesh) => {
		const matrix = toRoot.clone().multiply(mesh.matrixWorld)
		const attribute = mesh.geometry.attributes.position
		const positions = new Float32Array(attribute.count * 3)
		const v = new THREE.Vector3()
		for (let i = 0; i < attribute.count; i++) {
			v.fromBufferAttribute(attribute, i).applyMatrix4(matrix)
			positions[i * 3] = v.x
			positions[i * 3 + 1] = v.y
			positions[i * 3 + 2] = v.z
		}
		const index = mesh.geometry.index?.array ?? null
		const triangles = Math.floor((index ? index.length : attribute.count) / 3)
		return { positions, index, triangles }
	})
	const triangles = parts.reduce((sum, part) => sum + part.triangles, 0)
	const running = new Float64Array(triangles)
	const owner = new Uint32Array(triangles)
	const a = new THREE.Vector3()
	const b = new THREE.Vector3()
	const c = new THREE.Vector3()
	const corner = (part, t, k, into) => into.fromArray(part.positions, (part.index ? part.index[t * 3 + k] : t * 3 + k) * 3)
	let total = 0
	let at = 0
	parts.forEach((part, p) => {
		for (let t = 0; t < part.triangles; t++) {
			corner(part, t, 0, a)
			corner(part, t, 1, b)
			corner(part, t, 2, c)
			const area = b.sub(a).cross(c.sub(a)).length() / 2
			total += Number.isFinite(area) ? area : 0
			running[at] = total
			owner[at] = p
			at++
		}
	})
	if (!(total > 0)) {
		return { points: new Float32Array(0), normals: new Float32Array(0) }
	}

	const next = random(seed)
	const points = new Float32Array(count * 3)
	const normals = new Float32Array(count * 3)
	const normal = new THREE.Vector3()
	const firstOf = []
	let first = 0
	for (const part of parts) {
		firstOf.push(first)
		first += part.triangles
	}
	for (let i = 0; i < count; i++) {
		// The triangle whose share of the total holds this number
		const target = next() * total
		let lo = 0
		let hi = triangles - 1
		while (lo < hi) {
			const mid = (lo + hi) >> 1
			if (running[mid] <= target) {
				lo = mid + 1
			} else {
				hi = mid
			}
		}
		const part = parts[owner[lo]]
		const t = lo - firstOf[owner[lo]]
		corner(part, t, 0, a)
		corner(part, t, 1, b)
		corner(part, t, 2, c)
		// A point evenly spread over the triangle
		let u = next()
		let v = next()
		if (u + v > 1) {
			u = 1 - u
			v = 1 - v
		}
		points[i * 3] = a.x + u * (b.x - a.x) + v * (c.x - a.x)
		points[i * 3 + 1] = a.y + u * (b.y - a.y) + v * (c.y - a.y)
		points[i * 3 + 2] = a.z + u * (b.z - a.z) + v * (c.z - a.z)
		// The corners are in the root's space, so their normal is too
		normal.subVectors(c, a).cross(b.sub(a)).normalize().negate()
		normals[i * 3] = normal.x
		normals[i * 3 + 1] = normal.y
		normals[i * 3 + 2] = normal.z
	}
	return { points, normals }
}

/**
 * Every n-th point of the clouds, at most `count` of them.
 *
 * @param {THREE.Points[]} clouds - The clouds
 * @param {THREE.Matrix4} toRoot - From the world into the root's space
 * @param {number} count - How many points at most
 * @return {Float32Array} xyz per point
 */
function strideClouds(clouds, toRoot, count) {
	const sizes = clouds.map((cloud) => Math.min(cloud.geometry.attributes.position.count, cloud.geometry.drawRange.count))
	const total = sizes.reduce((sum, size) => sum + size, 0)
	const kept = Math.min(count, total)
	const points = new Float32Array(kept * 3)
	const step = total / Math.max(kept, 1)
	const v = new THREE.Vector3()
	let cloud = 0
	let before = 0
	let matrix = clouds.length ? toRoot.clone().multiply(clouds[0].matrixWorld) : null
	for (let i = 0; i < kept; i++) {
		const n = Math.floor(i * step)
		while (n >= before + sizes[cloud]) {
			before += sizes[cloud]
			cloud++
			matrix = toRoot.clone().multiply(clouds[cloud].matrixWorld)
		}
		v.fromBufferAttribute(clouds[cloud].geometry.attributes.position, n - before).applyMatrix4(matrix)
		points[i * 3] = v.x
		points[i * 3 + 1] = v.y
		points[i * 3 + 2] = v.z
	}
	return points
}
