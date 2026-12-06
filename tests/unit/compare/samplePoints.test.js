/**
 * The points Align fits: a mesh's surface, each triangle by its area, or every n-th point of
 * a scan, in the model's root's own space.
 */
import * as THREE from 'three'
import { samplePoints, samplePointsWithNormals } from '../../../src/compare/samplePoints.js'

/** A flat square of side `size` at height `z`, as a mesh */
function square(size, z) {
	const geometry = new THREE.PlaneGeometry(size, size)
	geometry.translate(0, 0, z)
	return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
}

const triples = (points) => Array.from({ length: points.length / 3 }, (_, i) => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]])

test('a mesh is sampled on its surface, in its root\'s own space', () => {
	const root = new THREE.Group()
	const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial())
	box.position.set(10, 0, 0)
	root.add(box)
	// The root's own placing is not in the samples
	root.rotation.set(0.3, 1.2, -0.4)
	root.scale.setScalar(3)
	root.position.set(-5, 7, 2)
	root.updateMatrixWorld(true)

	const points = triples(samplePoints(root, 500, 1))
	expect(points).toHaveLength(500)
	for (const [x, y, z] of points) {
		const d = [Math.abs(x - 10), Math.abs(y), Math.abs(z)]
		expect(Math.max(...d)).toBeCloseTo(1, 4)
	}
})

test('each triangle is sampled by its area', () => {
	const root = new THREE.Group()
	root.add(square(1, 0), square(3, 5))
	root.updateMatrixWorld(true)
	const points = triples(samplePoints(root, 4000, 2))
	const onLarge = points.filter(([, , z]) => Math.abs(z - 5) < 1e-6).length / points.length
	expect(onLarge).toBeGreaterThan(0.87)
	expect(onLarge).toBeLessThan(0.93)
})

test('the same seed gives the same points, and another seed others', () => {
	const root = new THREE.Group()
	root.add(new THREE.Mesh(new THREE.TorusKnotGeometry(), new THREE.MeshBasicMaterial()))
	root.updateMatrixWorld(true)
	expect(samplePoints(root, 300, 7)).toEqual(samplePoints(root, 300, 7))
	expect(samplePoints(root, 300, 7)).not.toEqual(samplePoints(root, 300, 8))
})

test('a scan gives every n-th point, or all of them when there are fewer', () => {
	const positions = new Float32Array(Array.from({ length: 300 }, (_, i) => i))
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
	const cloud = new THREE.Points(geometry, new THREE.PointsMaterial())
	cloud.position.set(1, 2, 3)
	const root = new THREE.Group()
	root.add(cloud)
	root.updateMatrixWorld(true)

	const ten = triples(samplePoints(root, 10, 1))
	expect(ten).toHaveLength(10)
	expect(ten[1]).toEqual([31, 33, 35])
	expect(samplePoints(root, 1000, 1)).toHaveLength(300)
})

test('what a tool draws over a model is not sampled', () => {
	const root = new THREE.Group()
	const model = square(1, 0)
	const tint = square(50, 9)
	tint.userData.tdvHelper = true
	const overlay = square(50, 8)
	overlay.userData.viewerOverlay = true
	root.add(model, tint, overlay)
	root.updateMatrixWorld(true)
	for (const [, , z] of triples(samplePoints(root, 200, 1))) {
		expect(z).toBe(0)
	}
})

test('a model with nothing to sample gives no points', () => {
	expect(samplePoints(new THREE.Group(), 100, 1)).toHaveLength(0)
})

test('a mesh\'s samples come with their triangle\'s normal, in the root\'s own space; a scan\'s with none', () => {
	const root = new THREE.Group()
	const flat = square(4, 2)
	flat.rotation.x = Math.PI / 2
	root.add(flat)
	root.rotation.y = 1
	root.updateMatrixWorld(true)
	const { points, normals } = samplePointsWithNormals(root, 50, 1)
	expect(normals).toHaveLength(points.length)
	for (const [x, y, z] of triples(normals)) {
		expect(Math.abs(y)).toBeCloseTo(1, 5)
		expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5)
	}

	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 1]), 3))
	const scan = new THREE.Group()
	scan.add(new THREE.Points(geometry, new THREE.PointsMaterial()))
	expect(samplePointsWithNormals(scan, 10, 1).normals).toBeNull()
})
