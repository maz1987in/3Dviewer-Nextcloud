/** Parts with round holes, made of loose triangles as an STL holds them. */
const THREE = require('three')

/**
 * @param {number[][][]} quads - Four corners each, counter-clockwise from outside
 * @return {THREE.Mesh} Their triangles
 */
function ofQuads(quads) {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]).flat(), 3))
	return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
}

/**
 * A plate 5 thick, z from 0 to 5, of squares 30 wide side by side along x, each with a hole
 * in its middle: the first about the origin.
 *
 * @param {Array<{radius: number, sides: number}>} holes - Each square's hole
 * @return {THREE.Mesh} The plate, without its outer sides
 */
function plateWith(...holes) {
	return ofQuads(holes.flatMap(({ radius, sides }, n) => Array.from({ length: sides }, (_, i) => {
		const at = (k, z, outer) => {
			const angle = 2 * Math.PI * k / sides
			const [c, s] = [Math.cos(angle), Math.sin(angle)]
			const reach = outer ? 15 / Math.max(Math.abs(c), Math.abs(s)) : radius
			return [30 * n + reach * c, reach * s, z]
		}
		return [
			[at(i, 5), at(i, 5, true), at(i + 1, 5, true), at(i + 1, 5)],
			[at(i + 1, 0), at(i + 1, 0, true), at(i, 0, true), at(i, 0)],
			[at(i, 0), at(i, 5), at(i + 1, 5), at(i + 1, 0)],
		]
	}).flat()))
}

/**
 * A wall swept up z, 10 high, along an outline in the plane.
 *
 * @param {number[][]} outline - Its points, closed
 * @return {THREE.Mesh} The wall
 */
const wallAlong = (outline) => ofQuads(outline.map(([x, y], i) => {
	const [u, v] = outline[(i + 1) % outline.length]
	return [[x, y, 0], [u, v, 0], [u, v, 10], [x, y, 10]]
}))

module.exports = { plateWith, wallAlong }
