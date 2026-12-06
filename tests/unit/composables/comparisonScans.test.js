/**
 * Comparing scans: an earlier version read as a Blob at a smaller budget, turned the open
 * scan's way, laid over it by the files' own coordinates (each scan is stored relative to
 * its own origin), drawn as a ghost of points, and counted by its points in the table.
 */
import * as THREE from 'three'
import { useComparison, GHOST_OPACITY, GHOST_COLOR } from '../../../src/composables/useComparison.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { fetchVersion } from '../../../src/utils/fileVersions.js'
import { centerObject } from '../../../src/utils/three-utils.js'
import { buildPointCloud } from '../../../src/pointclouds/buildPointCloud.js'
import { applyUp, upRotation } from '../../../src/pointclouds/upAxis.js'
import { SCAN_CEILING_BYTES } from '../../../src/pointclouds/limits.js'
import { getFileIdByPath } from '../../../src/loaders/multiFileHelpers.js'
import { readScanBody } from '../../../src/pointclouds/blobReader.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))
jest.mock('../../../src/pointclouds/blobReader.js', () => ({ readScanBody: jest.fn() }))
jest.mock('@nextcloud/router', () => ({ ...jest.requireActual('@nextcloud/router'), generateUrl: (url) => url }))

const VERSION = { id: '1', url: '/v/1', mtime: 1000, size: 1000, label: null, author: null }

/** Points at these file coordinates, written to the file as the reader keeps them */
const FILE_POINTS = [[1000, 2000, 30], [1004, 2001, 31], [1002, 2006, 35], [1001, 2003, 33]]

/**
 * A scan as the loader hands it over: stored relative to `origin`, centred on its box.
 *
 * @param {number[]} origin - The point the reader made its positions relative to
 * @param {number} [total] - How many points the file holds
 * @return {THREE.Points} The scan
 */
function scan(origin, total = FILE_POINTS.length) {
	const positions = new Float32Array(FILE_POINTS.flatMap((point) => point.map((value, axis) => value - origin[axis])))
	const sink = { positions, count: FILE_POINTS.length, total, origin, bounds: { min: [0, 0, 0], max: [0, 0, 0] } }
	const points = buildPointCloud(sink, { fileName: 'site.las', format: 'las', unit: 'm', defaultUp: '+z' })
	points.updateMatrixWorld(true)
	centerObject(points)
	points.updateMatrixWorld(true)
	return points
}

/** A mesh at the same file coordinates, centred as the loader centres it */
function mesh() {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FILE_POINTS.slice(0, 3).flat()), 3))
	const root = new THREE.Group()
	root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()))
	root.updateMatrixWorld(true)
	centerObject(root)
	root.updateMatrixWorld(true)
	return root
}

/**
 * @param {THREE.Object3D} root - A model
 * @return {THREE.Vector3[]} The world position of each vertex or point under it
 */
function worldPoints(root) {
	root.updateMatrixWorld(true)
	const out = []
	root.traverse((child) => {
		const position = child.geometry?.attributes?.position
		if (position && (child.isPoints || child.isMesh)) {
			for (let i = 0; i < position.count; i++) {
				out.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld))
			}
		}
	})
	return out
}

/** The open model and a version of `filename`, side by side as Compare lays them out */
async function compare(openModel, versionModel, { filename = 'site.las', scanUp = null } = {}) {
	const scene = new THREE.Scene()
	scene.add(openModel)
	fetchVersion.mockResolvedValue(new Blob(['scan']))
	loadModelByExtension.mockResolvedValue({ object3D: versionModel, animations: [] })
	const comparison = useComparison()
	await comparison.loadComparisonModelFromVersion(VERSION, { fileId: 1, filename, dirPath: '/' }, { THREE, scene, scanUp })
	const fit = jest.fn()
	comparison.fitBothModelsToView(openModel, comparison.comparisonModel.value, fit, scene)
	return { scene, comparison, fit }
}

beforeEach(() => jest.clearAllMocks())

test('an earlier version of a scan is read as a Blob, at a quarter of the budget, and can be cancelled', async () => {
	await compare(scan([1000, 2000, 30]), scan([1000, 2000, 30]))

	expect(fetchVersion).toHaveBeenCalledWith(VERSION, expect.objectContaining({ responseType: 'blob', signal: expect.any(AbortSignal) }))
	const [extension, body, context] = loadModelByExtension.mock.calls[0]
	expect(extension).toBe('las')
	expect(body).toBeInstanceOf(Blob)
	expect(context.pointBudget).toBe(5_000_000)
	expect(context.abortController).toBeInstanceOf(AbortController)
})

test('a PLY, which may be a scan, is read as a Blob too; a mesh format as before', async () => {
	await compare(mesh(), mesh(), { filename: 'part.ply' })
	expect(fetchVersion.mock.calls[0][1].responseType).toBe('blob')

	jest.clearAllMocks()
	await compare(mesh(), mesh(), { filename: 'part.stl' })
	expect(fetchVersion.mock.calls[0][1].responseType).toBeUndefined()
})

test('a version of a scan too large to read is refused before it is downloaded', async () => {
	const comparison = useComparison()
	const huge = { ...VERSION, size: SCAN_CEILING_BYTES + 1 }

	await expect(comparison.loadComparisonModelFromVersion(huge, { fileId: 1, filename: 'site.las', dirPath: '/' }, { THREE, scene: new THREE.Scene() })).rejects.toThrow()

	expect(fetchVersion).not.toHaveBeenCalled()
	expect(comparison.comparisonModel.value).toBeNull()
	expect(comparison.loadingComparison.value).toBe(false)
})

test('the scan compared is turned the way the open scan is turned', async () => {
	const { comparison } = await compare(scan([1000, 2000, 30]), scan([1000, 2000, 30]), { scanUp: '-y' })
	const root = comparison.comparisonModel.value.children[0]

	expect(root.userData.tdvPointCloud.up).toBe('-y')
	expect(root.rotation.equals(upRotation('-y'))).toBe(true)
})

test('with no open scan to follow, the scan compared keeps its own up', async () => {
	const { comparison } = await compare(mesh(), scan([1000, 2000, 30]))
	const root = comparison.comparisonModel.value.children[0]

	expect(root.userData.tdvPointCloud.up).toBe('+z')
	expect(root.rotation.equals(upRotation('+z'))).toBe(true)
})

test('Overlay lays a scan stored from another origin on the points of the open scan', async () => {
	const openModel = scan([1000, 2000, 30])
	applyUp(openModel, '+z')
	openModel.position.y += 2
	const { scene, comparison, fit } = await compare(openModel, scan([997, 2010, 29]), { scanUp: '+z' })

	comparison.setOverlay(true, openModel, fit, scene)

	const open = worldPoints(openModel)
	const ghost = worldPoints(comparison.comparisonModel.value)
	expect(ghost).toHaveLength(open.length)
	open.forEach((point, i) => expect(ghost[i].distanceTo(point)).toBeLessThan(1e-3))
})

test('Overlay lays a mesh on a scan, in the file\'s coordinates', async () => {
	const openModel = scan([1000, 2000, 30])
	applyUp(openModel, '+z')
	const { scene, comparison, fit } = await compare(openModel, mesh(), { filename: 'site.stl' })

	comparison.setOverlay(true, openModel, fit, scene)

	const open = worldPoints(openModel)
	worldPoints(comparison.comparisonModel.value).forEach((vertex, i) => expect(vertex.distanceTo(open[i])).toBeLessThan(1e-3))
})

test('the ghost of a scan is one see-through points material at its point size, and Overlay off gives its own back', async () => {
	const openModel = scan([1000, 2000, 30])
	const versionModel = scan([1000, 2000, 30])
	versionModel.material.size = 3
	const own = versionModel.material
	const { scene, comparison, fit } = await compare(openModel, versionModel)

	comparison.setOverlay(true, openModel, fit, scene)

	const ghost = versionModel.material
	expect(ghost).toBeInstanceOf(THREE.PointsMaterial)
	expect(ghost.color.getHex()).toBe(GHOST_COLOR)
	expect(ghost.transparent).toBe(true)
	expect(ghost.opacity).toBe(GHOST_OPACITY)
	expect(ghost.depthWrite).toBe(false)
	expect(ghost.vertexColors).toBe(false)
	expect(ghost.size).toBe(3)
	expect(ghost.sizeAttenuation).toBe(false)

	comparison.setOverlay(false, openModel, fit, scene)
	expect(versionModel.material).toBe(own)

	comparison.setOverlay(true, openModel, fit, scene)
	comparison.clearComparison(scene)
	expect(versionModel.material).toBe(own)
})

test('the table counts the points in each file, and no meshes', async () => {
	const openModel = scan([1000, 2000, 30], 4_000_000)
	const { comparison } = await compare(openModel, scan([1000, 2000, 30], 3_500_000))

	const diff = comparison.computeDiffStats(openModel, 'site.las', 1000)

	expect(diff.original).toMatchObject({ points: 4_000_000, vertices: 0, faces: 0, meshes: 0 })
	expect(diff.comparison).toMatchObject({ points: 3_500_000, vertices: 0, faces: 0, meshes: 0 })
	expect(diff.delta.points).toBe(-500_000)
	expect(diff.original.bbox.x).toBeCloseTo(4000, 3)
})

test('a mesh has no points in the table', async () => {
	const { comparison } = await compare(mesh(), mesh(), { filename: 'part.stl' })
	const diff = comparison.computeDiffStats(mesh(), 'part.stl', 1)
	expect(diff.original.points).toBe(0)
	expect(diff.comparison.points).toBe(0)
	expect(diff.original.vertices).toBe(3)
})

describe('a scan picked from the files', () => {
	const response = { ok: true, headers: { get: () => null }, arrayBuffer: jest.fn() }
	beforeEach(() => {
		getFileIdByPath.mockResolvedValue({ id: 7 })
		global.fetch = jest.fn(() => Promise.resolve(response))
	})

	test('is read as a Blob within the scan ceiling, at a quarter of the budget, and can be cancelled', async () => {
		const blob = new Blob(['scan'])
		readScanBody.mockResolvedValue(blob)
		loadModelByExtension.mockResolvedValue({ object3D: scan([1000, 2000, 30]), animations: [] })
		const comparison = useComparison()

		await comparison.loadComparisonModelFromPath('/surveys/site.laz', { THREE, scene: new THREE.Scene() })

		expect(readScanBody).toHaveBeenCalledWith(response, expect.objectContaining({ signal: expect.any(AbortSignal) }))
		expect(response.arrayBuffer).not.toHaveBeenCalled()
		const [, body, context] = loadModelByExtension.mock.calls[0]
		expect(body).toBe(blob)
		expect(context.pointBudget).toBe(5_000_000)
		expect(context.abortController.signal).toBe(readScanBody.mock.calls[0][1].signal)
	})

	test('stopped while it is read, is taken out of the scene and the stop reported', async () => {
		readScanBody.mockResolvedValue(new Blob(['scan']))
		const comparison = useComparison()
		const scene = new THREE.Scene()
		const cloud = scan([1000, 2000, 30])
		// The loader puts the model in the scene as it finishes; the comparison ended meanwhile
		loadModelByExtension.mockImplementation(async (extension, body, context) => {
			context.scene.add(cloud)
			comparison.clearComparison()
			return { object3D: cloud, animations: [] }
		})

		await expect(comparison.loadComparisonModelFromPath('/surveys/site.las', { THREE, scene })).rejects.toMatchObject({ name: 'AbortError' })

		expect(cloud.parent).toBeNull()
		expect(comparison.comparisonModel.value).toBeNull()
		expect(comparison.comparisonError.value).toBeNull()
		expect(comparison.loadingComparison.value).toBe(false)
	})
})

test('an earlier version stopped as its loader finishes is taken out of the scene', async () => {
	const comparison = useComparison()
	const scene = new THREE.Scene()
	const cloud = scan([1000, 2000, 30])
	fetchVersion.mockResolvedValue(new Blob(['scan']))
	loadModelByExtension.mockImplementation(async (extension, body, context) => {
		context.scene.add(cloud)
		comparison.clearComparison()
		return { object3D: cloud, animations: [] }
	})

	await expect(comparison.loadComparisonModelFromVersion(VERSION, { fileId: 1, filename: 'site.las', dirPath: '/' }, { THREE, scene })).rejects.toMatchObject({ name: 'AbortError' })

	expect(cloud.parent).toBeNull()
})

test('the scan compared turns with the open scan', async () => {
	const { comparison } = await compare(scan([1000, 2000, 30]), scan([1000, 2000, 30]), { scanUp: '+z' })
	const root = comparison.comparisonModel.value.children[0]

	expect(await comparison.turnComparisonScan('-y')).toBe(true)

	expect(root.userData.tdvPointCloud.up).toBe('-y')
	expect(root.rotation.equals(upRotation('-y'))).toBe(true)
})

test('a mesh compared is not turned', async () => {
	const versionModel = mesh()
	const { comparison } = await compare(scan([1000, 2000, 30]), versionModel, { filename: 'site.stl' })
	const before = versionModel.rotation.clone()

	expect(await comparison.turnComparisonScan('-y')).toBe(false)
	expect(versionModel.rotation.equals(before)).toBe(true)
})

test('laid out again, as after a turn, the comparison is in the scene once and is not its own parent', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, comparison, fit } = await compare(openModel, scan([1000, 2000, 30]))
	const wrapper = comparison.comparisonModel.value

	comparison.fitBothModelsToView(openModel, wrapper, fit, scene)

	expect(comparison.comparisonModel.value).toBe(wrapper)
	expect(scene.children.filter((child) => child === wrapper)).toHaveLength(1)
	expect(wrapper.parent).toBe(scene)
})
