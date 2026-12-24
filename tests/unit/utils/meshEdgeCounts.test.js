/**
 * What the statistics say of a mesh's edges: which belong to one triangle only, and which
 * to more than two. Counted with sorted numbers rather than a map keyed by text, which cost
 * about a second per million triangles; the plain count here is what both must agree with.
 * Corners in the same place are one, however many times the file stores them, and a triangle
 * with two of its corners in one place has no edges.
 */
import * as THREE from 'three'
import { computeMeshStats } from '../../../src/utils/modelMeasures.js'

/** Each edge's triangles, counted the plain way */
function plainCount(geometry) {
	const { index, attributes: { position } } = geometry
	const placeOf = (i) => [position.getX(i), position.getY(i), position.getZ(i)].join()
	const uses = new Map()
	for (let i = 0; i < index.count; i += 3) {
		const corners = [0, 1, 2].map((k) => placeOf(index.getX(i + k)))
		if (new Set(corners).size < 3) continue
		corners.forEach((a, k) => {
			const b = corners[(k + 1) % 3]
			const key = a < b ? `${a}|${b}` : `${b}|${a}`
			uses.set(key, (uses.get(key) ?? 0) + 1)
		})
	}
	const counts = [...uses.values()]
	return {
		boundaryEdges: counts.filter((count) => count === 1).length,
		nonManifoldEdges: counts.filter((count) => count > 2).length,
	}
}

function indexed(positions, index) {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
	geometry.setIndex(index)
	return geometry
}

const CORNERS = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1]
const TETRAHEDRON = [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3]
const random = new THREE.BufferGeometry()
random.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 90 }, (_, i) => (i * 37) % 11), 3))
random.setIndex(Array.from({ length: 600 }, (_, i) => (i * i * 7 + i * 13) % 30))

test.each([
	['closed', indexed(CORNERS, TETRAHEDRON), true],
	['open', indexed(CORNERS, TETRAHEDRON.slice(3)), false],
	['with an edge three triangles share', indexed(CORNERS, [...TETRAHEDRON, 0, 1, 4]), false],
	['with a triangle that is a line', indexed(CORNERS, [...TETRAHEDRON, 0, 0, 1]), true],
	['a grid of many triangles', new THREE.PlaneGeometry(1, 1, 40, 25), false],
	['every which way', random, false],
	['whose corners each face has of its own', new THREE.BoxGeometry(1, 1, 1, 3, 4, 5), true],
	['of no triangles', indexed(CORNERS, []), false],
])('a mesh %s: its edges are counted as they are', (name, geometry, watertight) => {
	const stats = computeMeshStats(new THREE.Mesh(geometry))

	expect(stats).toMatchObject(plainCount(geometry))
	expect(stats.watertight).toBe(watertight)
})

test.each([
	['a second triangle of one corner', [0, 2, 1, 0], [0, 2, 1]],
	['a third triangle of one corner', [0, 2, 1, 0, 1, 3, 1], [0, 2, 1, 0, 1, 3]],
	['a second triangle of two corners', [0, 2, 1, 0, 1], [0, 2, 1]],
])('%s, which is never drawn, is left out', (name, index, whole) => {
	const stats = computeMeshStats(new THREE.Mesh(indexed(CORNERS, index)))

	expect(stats).toEqual(computeMeshStats(new THREE.Mesh(indexed(CORNERS, whole))))
	expect(stats.surfaceArea).toBeGreaterThan(0)
})

test('corners without an index that make no whole triangle are left out too', () => {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(CORNERS.slice(0, 12), 3))

	expect(computeMeshStats(new THREE.Mesh(geometry)).surfaceArea).toBeCloseTo(0.5)
})

test('no map entry is made for each edge, which is what made a large model freeze the page', () => {
	const set = jest.spyOn(Map.prototype, 'set')
	computeMeshStats(new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 20, 20)))
	const entries = set.mock.calls.length
	set.mockRestore()

	expect(entries).toBe(0)
})
