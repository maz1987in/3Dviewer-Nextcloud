import * as THREE from 'three'

const triangle = new THREE.Triangle()
const onTriangle = new THREE.Vector3()
const local = new THREE.Vector3()
const world = new THREE.Vector3()
const undo = new THREE.Matrix4()
const bounds = new THREE.Box3()

/**
 * The distance from a point to a part's surface, placed as given.
 *
 * @param {THREE.Vector3} point - in the space the placement places the part in
 * @param {THREE.Mesh} mesh - the part
 * @param {THREE.Matrix4} placement - where the part is
 * @param {number} within - stop at the first triangle this near
 * @return {number}
 */
function distanceToSurface(point, mesh, placement, within) {
	const geometry = mesh.geometry
	const position = geometry?.attributes?.position
	if (!position) {
		return Infinity
	}
	local.copy(point).applyMatrix4(undo.copy(placement).invert())
	const index = geometry.index
	const count = index ? index.count : position.count
	let best = Infinity
	for (let i = 0; i + 2 < count; i += 3) {
		const a = index ? index.getX(i) : i
		const b = index ? index.getX(i + 1) : i + 1
		const c = index ? index.getX(i + 2) : i + 2
		triangle.a.fromBufferAttribute(position, a)
		triangle.b.fromBufferAttribute(position, b)
		triangle.c.fromBufferAttribute(position, c)
		triangle.closestPointToPoint(local, onTriangle)
		// Measured in the world: a scaled part's own units are not the scene's
		const distance = world.copy(onTriangle).applyMatrix4(placement).distanceTo(point)
		if (distance < best) {
			best = distance
			if (best <= within) {
				break
			}
		}
	}
	return best
}

/**
 * The part a point is on: the one whose surface is nearest, if within the tolerance. Parts
 * whose box is further than the best found so far are not looked into.
 *
 * @param {THREE.Vector3} point - in the space the placements place the parts in
 * @param {Array<{mesh: THREE.Mesh, placement: THREE.Matrix4}>} parts - each part, placed
 * @param {number} tolerance - how far from a surface a point may be and still be on it
 * @return {?object} the part, as given, or null
 */
export function closestPart(point, parts, tolerance) {
	const byBox = []
	for (const part of parts) {
		const geometry = part.mesh.geometry
		if (!geometry) {
			continue
		}
		if (!geometry.boundingBox) {
			geometry.computeBoundingBox()
		}
		bounds.copy(geometry.boundingBox).applyMatrix4(part.placement)
		const boxDistance = bounds.distanceToPoint(point)
		if (boxDistance <= tolerance) {
			byBox.push({ part, boxDistance })
		}
	}
	byBox.sort((a, b) => a.boxDistance - b.boxDistance)

	// On a surface: no other part can be nearer, and on a face two parts share, the first
	// given is the one
	const onSurface = tolerance * 1e-3
	let found = null
	let best = tolerance
	for (const { part, boxDistance } of byBox) {
		if (boxDistance > best) {
			break
		}
		const distance = distanceToSurface(point, part.mesh, part.placement, onSurface)
		if (found === null ? distance <= best : distance < best) {
			best = distance
			found = part
			if (best <= onSurface) {
				break
			}
		}
	}
	return found
}
