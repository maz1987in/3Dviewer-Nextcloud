/**
 * What the statistics panel says about a scan: its points, the share of them shown, and
 * which attributes the file has; never triangles it doesn't have.
 */
import * as THREE from 'three'
import { useModelStats } from '../../../src/composables/useModelStats.js'

function scan({ count = 3, total = count, attributes = { color: true, intensity: false, classification: true } } = {}) {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array(count * 3).fill(0).map((_, i) => i), 3))
	const points = new THREE.Points(geometry, new THREE.PointsMaterial())
	points.userData.tdvPointCloud = { format: 'xyz', count, total, attributes }
	return points
}

test('a scan reports its points and attributes, and no triangles', () => {
	const stats = useModelStats().analyzeModel(scan({ count: 3, total: 12 }), 'site.xyz', 100)

	expect(stats.isPointCloud).toBe(true)
	expect(stats.pointCount).toBe(3)
	expect(stats.pointTotal).toBe(12)
	expect(stats.pointAttributes).toEqual(['color', 'classification'])
	expect(stats.faces).toBe(0)
	expect(stats.meshes).toBe(0)
	expect(stats.boundingBox.x).toBeGreaterThan(0)
})

test('a mesh is not a scan', () => {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())

	const stats = useModelStats().analyzeModel(mesh, 'box.stl', 100)

	expect(stats.isPointCloud).toBe(false)
	expect(stats.pointCount).toBe(0)
	expect(stats.faces).toBe(12)
})

test('a splat reports its splats and its extent, and not the box that measures it', () => {
	const root = new THREE.Group()
	const proxy = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 0.5), new THREE.MeshBasicMaterial({ visible: false }))
	proxy.userData.tdvBoundsProxy = true
	root.add(new THREE.Object3D(), proxy)
	root.userData.tdvSplat = { format: 'spz', count: 1000, total: 4000, unit: 'm', defaultUp: '+y', up: '+y' }

	const stats = useModelStats().analyzeModel(root, 'room.spz', 100)

	expect(stats.isSplat).toBe(true)
	expect(stats.splatCount).toBe(1000)
	expect(stats.splatTotal).toBe(4000)
	expect(stats.isPointCloud).toBe(false)
	expect(stats.vertices).toBe(0)
	expect(stats.faces).toBe(0)
	expect(stats.meshes).toBe(0)
	expect(stats.materialCount).toBe(0)
	expect(stats.boundingBox.x).toBeCloseTo(2)
	expect(stats.boundingBox.y).toBeCloseTo(1)
})

describe('textures that arrive after the model', () => {
	const image = { width: 0, height: 0, src: 'wood.png' }
	const textured = () => {
		image.width = 0
		image.height = 0
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ map: new THREE.Texture(image) }))
		mesh.geometry.attributes.position.getX = jest.fn(mesh.geometry.attributes.position.getX)
		return mesh
	}
	beforeEach(() => jest.useFakeTimers())
	afterEach(() => jest.useRealTimers())

	test('are read again until they are in, without measuring the meshes again', () => {
		const stats = useModelStats()
		const mesh = textured()
		expect(stats.analyzeModel(mesh, 'box.obj', 100).texturePendingCount).toBe(1)
		stats.selectMesh(mesh.uuid)
		const reads = mesh.geometry.attributes.position.getX.mock.calls.length
		expect(reads).toBeGreaterThan(0)

		expect(stats.texturesArriving()).toBe(false)
		stats.followPendingTextures(mesh)
		jest.advanceTimersByTime(3000)
		expect(stats.modelStats.value.texturePendingCount).toBe(1)
		expect(stats.texturesArriving()).toBe(true)
		image.width = 64
		image.height = 32
		jest.advanceTimersByTime(1000)

		expect(stats.modelStats.value.texturePendingCount).toBe(0)
		expect(stats.texturesArriving()).toBe(false)
		expect(stats.modelStats.value.textures[0]).toMatchObject({ width: 64, height: 32 })
		expect(mesh.geometry.attributes.position.getX.mock.calls.length).toBe(reads)
		// The part someone picked meanwhile stays picked
		expect(stats.selectedMeshUuid.value).toBe(mesh.uuid)
		expect(jest.getTimerCount()).toBe(0)
	})

	test('are given up on after eight seconds', () => {
		const stats = useModelStats()
		const mesh = textured()
		stats.analyzeModel(mesh, 'box.obj', 100)
		stats.followPendingTextures(mesh)

		jest.advanceTimersByTime(8000)

		expect(jest.getTimerCount()).toBe(0)
		expect(stats.texturesArriving()).toBe(false)
	})

	test('are not read into the statistics of the next model', () => {
		const stats = useModelStats()
		const mesh = textured()
		stats.analyzeModel(mesh, 'box.obj', 100)
		let shown = mesh
		stats.followPendingTextures(mesh, () => shown === mesh)
		shown = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
		stats.analyzeModel(shown, 'plain.stl', 100)

		jest.advanceTimersByTime(1000)

		expect(stats.modelStats.value.textureCount).toBe(0)
		expect(jest.getTimerCount()).toBe(0)
	})

	test('nothing is waited for when they are all in', () => {
		const stats = useModelStats()
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
		stats.analyzeModel(mesh, 'box.stl', 100)
		stats.followPendingTextures(mesh)

		expect(jest.getTimerCount()).toBe(0)
	})
})
