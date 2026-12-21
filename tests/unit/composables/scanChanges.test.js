/**
 * Compare's "Changes" between two scans: measured in the open scan's own space, the earlier
 * one placed by its origin as Overlay places it; drawn as points beside the scan in the
 * scene, following it; and let go of when the comparison ends.
 */
import * as THREE from 'three'
import { useComparison } from '../../../src/composables/useComparison.js'
import { useVersionChanges } from '../../../src/composables/useVersionChanges.js'
import { measureChanges, measureScanChanges, measureSurfaceChanges } from '../../../src/printCheck/printCheckClient.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { fetchVersion } from '../../../src/utils/fileVersions.js'
import { centerObject } from '../../../src/utils/three-utils.js'
import { buildPointCloud } from '../../../src/pointclouds/buildPointCloud.js'
import { MOVED_BY, rememberOwnTransform } from '../../../src/utils/viewerTransforms.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))
jest.mock('../../../src/printCheck/printCheckClient.js', () => ({ measureChanges: jest.fn(), measureScanChanges: jest.fn(), measureSurfaceChanges: jest.fn() }))
jest.mock('@nextcloud/router', () => ({ ...jest.requireActual('@nextcloud/router'), generateUrl: (url) => url }))

const VERSION = { id: '1', url: '/v/1', mtime: 1000, size: 1000, label: null, author: null }

/** Points at these file coordinates */
const FILE_POINTS = [[1000, 2000, 30], [1004, 2001, 31], [1002, 2006, 35], [1001, 2003, 33]]

/**
 * A scan as the loader hands it over: stored relative to `origin`, centred on its box.
 *
 * @param {number[]} origin - The point the reader made its positions relative to
 * @return {THREE.Points} The scan
 */
function scan(origin) {
	const positions = new Float32Array(FILE_POINTS.flatMap((point) => point.map((value, axis) => value - origin[axis])))
	const sink = { positions, count: FILE_POINTS.length, total: FILE_POINTS.length, origin, bounds: { min: [0, 0, 0], max: [0, 0, 0] } }
	const points = buildPointCloud(sink, { fileName: 'site.las', format: 'las', unit: 'm', defaultUp: '+z' })
	points.updateMatrixWorld(true)
	centerObject(points)
	points.updateMatrixWorld(true)
	return points
}

/** A mesh, centred as the loader centres it */
function mesh() {
	const root = new THREE.Group()
	root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
	root.updateMatrixWorld(true)
	return root
}

/** The open scan and an earlier version, side by side as Compare lays them out. */
async function compare(openModel, versionModel, { filename = 'site.las', mmPerUnit = 1000 } = {}) {
	const scene = new THREE.Scene()
	scene.add(openModel)
	fetchVersion.mockResolvedValue(new Blob(['scan']))
	loadModelByExtension.mockResolvedValue({ object3D: versionModel, animations: [] })
	const comparison = useComparison()
	await comparison.loadComparisonModelFromVersion(VERSION, { fileId: 1, filename, dirPath: '/' }, { THREE, scene, scanUp: '+z' })
	comparison.fitBothModelsToView(openModel, comparison.comparisonModel.value, jest.fn(), scene)
	const changes = useVersionChanges({ scene: () => scene, camera: () => null, renderer: () => null, mmPerUnit: () => mmPerUnit })
	return { scene, changes, earlier: comparison.comparisonModel.value }
}

/** Objects in the scene that are neither model */
const extras = (scene, ...models) => scene.children.filter((child) => !models.includes(child))

/** xyz triples of `positions` after `matrix` (16 numbers, column-major) */
function placed(positions, matrix) {
	const m = new THREE.Matrix4().fromArray(matrix)
	const list = []
	for (let i = 0; i < positions.length; i += 3) {
		list.push(new THREE.Vector3(positions[i], positions[i + 1], positions[i + 2]).applyMatrix4(m).toArray())
	}
	return list
}

/** What the worker would answer */
function answer({ added = [], removed = [], tolerance = 0.5, range = 2, largestAdded = 0, largestRemoved = 0 } = {}) {
	measureScanChanges.mockImplementation((open, earlier, { onProgress }) => {
		onProgress?.(1, 1)
		return Promise.resolve({
			tolerance,
			range,
			largestAdded,
			largestRemoved,
			added: { positions: new Float32Array(added.flatMap(([p]) => p)), change: new Float32Array(added.map(([, c]) => c)) },
			removed: { positions: new Float32Array(removed.flatMap(([p]) => p)), change: new Float32Array(removed.map(([, c]) => c)) },
		})
	})
}

beforeEach(() => jest.clearAllMocks())

test('two scans stored from different origins are measured in the open scan\'s space, the earlier one where Overlay puts it', async () => {
	const openModel = scan([1000, 2000, 30])
	const { changes, earlier } = await compare(openModel, scan([1003, 1990, 20]))
	answer()

	await changes.run(openModel, earlier)

	expect(measureChanges).not.toHaveBeenCalled()
	expect(measureScanChanges).toHaveBeenCalledTimes(1)
	const [open, before, options] = measureScanChanges.mock.calls[0]
	const openPlaced = placed(open, options.matrices[0])
	const earlierPlaced = placed(before, options.matrices[1])
	// The same file points, so the earlier ones land on the open ones
	earlierPlaced.forEach((point, i) => point.forEach((value, axis) => expect(value).toBeCloseTo(openPlaced[i][axis], 4)))
	// In the open scan's own space: its file coordinates less its origin
	openPlaced.forEach((point, i) => point.forEach((value, axis) => expect(value).toBeCloseTo(FILE_POINTS[i][axis] - [1000, 2000, 30][axis], 4)))
	expect(options.millimetresPerUnit).toBeCloseTo(1000, 6)
})

test('what changed is reported in millimetres, and drawn in the scene beside the scan, not in it', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer({ added: [[[4, 1, 1], 2]], removed: [[[2, 6, 5], -3], [[1, 3, 3], -1]], largestAdded: 2, largestRemoved: 3 })

	await changes.run(openModel, earlier)

	expect(changes.state.value).toMatchObject({ state: 'done', progress: 1, tolerance: 500, largestAdded: 2000, largestRemoved: 3000, unchanged: false })
	const [group] = extras(scene, openModel, earlier)
	expect(group.userData.viewerOverlay).toBe(true)
	const counts = group.children.map((points) => points.geometry.getAttribute('change').count)
	expect(counts).toEqual([1, 2])
	expect(openModel.children).toHaveLength(0)
})

test('the colours follow the open scan when it is turned or moved, and hide with it', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer({ added: [[[4, 1, 1], 2]], largestAdded: 2 })
	await changes.run(openModel, earlier)
	const [group] = extras(scene, openModel, earlier)

	openModel.rotation.x = -Math.PI / 2
	openModel.position.set(5, 0, 0)
	openModel.updateMatrixWorld(true)
	changes.sync()
	group.updateMatrixWorld(true)
	expect(group.matrixWorld.equals(openModel.matrixWorld)).toBe(true)

	openModel.visible = false
	changes.sync()
	expect(group.visible).toBe(false)
	openModel.visible = true
	changes.sync()
	expect(group.visible).toBe(true)
})

test('the colours are a pixel larger than the scan\'s points, and keep so when they are resized', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer({ added: [[[4, 1, 1], 2]], largestAdded: 2 })
	await changes.run(openModel, earlier)
	const [group] = extras(scene, openModel, earlier)
	expect(group.children[0].material.size).toBe(openModel.material.size + 1)

	openModel.material.size = 6
	changes.sync()
	expect(group.children[0].material.size).toBe(7)
})

test('clearing takes the colours away', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer({ added: [[[4, 1, 1], 2]], largestAdded: 2 })
	await changes.run(openModel, earlier)
	const [group] = extras(scene, openModel, earlier)
	const dispose = jest.spyOn(group.children[0].geometry, 'dispose')

	changes.clear()

	expect(extras(scene, openModel, earlier)).toEqual([])
	expect(dispose).toHaveBeenCalled()
	expect(changes.state.value.state).toBe('idle')
})

test('two scans alike: nothing is drawn, and the key says nothing changed', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer({ largestAdded: 0.1, largestRemoved: 0.2 })

	await changes.run(openModel, earlier)

	expect(changes.state.value).toMatchObject({ state: 'done', unchanged: true })
	expect(extras(scene, openModel, earlier)).toEqual([])
})

test('stopped while it measures, it says so and draws nothing', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	measureScanChanges.mockRejectedValue(new DOMException('stopped', 'AbortError'))

	await changes.run(openModel, earlier)

	expect(changes.state.value.state).toBe('cancelled')
	expect(extras(scene, openModel, earlier)).toEqual([])
})

test('a scan that also holds a mesh is not measured against a mesh', async () => {
	const openModel = scan([1000, 2000, 30])
	openModel.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
	const { changes, earlier } = await compare(openModel, mesh(), { filename: 'site.ply' })

	await changes.run(openModel, earlier)

	expect(measureSurfaceChanges).not.toHaveBeenCalled()
	expect(measureScanChanges).not.toHaveBeenCalled()
	expect(measureChanges).not.toHaveBeenCalled()
	expect(changes.state.value.state).toBe('idle')
})

test('pointing at a coloured point reads its change, until the colours go', async () => {
	const openModel = scan([1000, 2000, 30])
	const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	const canvas = document.createElement('canvas')
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
	// Looking straight at the added point, from 40 units away
	const at = new THREE.Vector3(4, 1, 1).applyMatrix4(openModel.matrixWorld)
	const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
	camera.position.copy(at).add(new THREE.Vector3(0, 0, 40))
	camera.lookAt(at)
	camera.updateMatrixWorld(true)
	const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1000 })
	answer({ added: [[[4, 1, 1], 2]], largestAdded: 2 })
	const point = (x = 50, y = 50) => canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }))
	const frame = () => new Promise((resolve) => setTimeout(resolve, 50))

	await changes.run(openModel, earlier)
	point()
	await frame()
	expect(changes.hoverMm.value).toBeCloseTo(2000, 3)

	point(1, 1)
	await frame()
	expect(changes.hoverMm.value).toBeNull()

	changes.clear()
	point()
	await frame()
	expect(changes.hoverMm.value).toBeNull()
})

test('given a placing, as after Align, the earlier scan is measured where that puts it', async () => {
	const openModel = scan([1000, 2000, 30])
	const { changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer()
	const placing = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(5, 0, 0)

	await changes.run(openModel, earlier, placing)

	const [, before, options] = measureScanChanges.mock.calls[0]
	const earlierPlaced = placed(before, options.matrices[1])
	FILE_POINTS.forEach((point, i) => {
		const local = new THREE.Vector3(...point.map((value, axis) => value - [1000, 2000, 30][axis])).applyMatrix4(placing)
		local.toArray().forEach((value, axis) => expect(earlierPlaced[i][axis]).toBeCloseTo(value, 3))
	})
})

test('a size chosen is given to the measure, and the key is told it is not the automatic one', async () => {
	const openModel = scan([1000, 2000, 30])
	const { changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
	answer()

	await changes.run(openModel, earlier)
	expect(measureScanChanges.mock.calls[0][2].toleranceMm).toBeNull()
	expect(changes.state.value.automatic).toBe(true)

	changes.clear()
	await changes.run(openModel, earlier, null, { toleranceMm: 50 })
	expect(measureScanChanges.mock.calls[1][2].toleranceMm).toBe(50)
	expect(changes.state.value.automatic).toBe(false)
	// Two scans leave no points out: the key has no field for it
	expect(changes.state.value).toMatchObject({ scanMesh: false, farMm: null, leftOut: 0 })
})

describe('a scan against a mesh', () => {
	/** What the worker would answer for a scan against a mesh */
	function answerSurface({ added = [], removed = [], far = [], tolerance = 0.5, range = 2, largestAdded = 0, largestRemoved = 0, leftOut = far.length } = {}) {
		measureSurfaceChanges.mockImplementation((points, surfaces, { onProgress }) => {
			onProgress?.(1, 1)
			return Promise.resolve({
				tolerance,
				range,
				largestAdded,
				largestRemoved,
				leftOut,
				added: { positions: new Float32Array(added.flatMap(([p]) => p)), change: new Float32Array(added.map(([, c]) => c)) },
				removed: { positions: new Float32Array(removed.flatMap(([p]) => p)), change: new Float32Array(removed.map(([, c]) => c)) },
				far: { positions: new Float32Array(far.flat()) },
			})
		})
	}

	/** Every vertex of a mesh's geometry, xyz */
	const vertices = (geometry) => {
		const list = []
		const position = geometry.attributes.position
		for (let i = 0; i < position.count; i++) {
			list.push([position.getX(i), position.getY(i), position.getZ(i)])
		}
		return list
	}
	/** xyz triples of a flat array */
	const triples = (positions) => Array.from({ length: positions.length / 3 }, (_, i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]])

	test('stopped or failed, the key keeps the far field and its size, as it keeps the smallest change\'s', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier } = await compare(openModel, mesh(), { filename: 'site.ply' })

		measureSurfaceChanges.mockRejectedValue(new DOMException('stopped', 'AbortError'))
		await changes.run(openModel, earlier, null, { farMm: 20 })
		expect(changes.state.value).toMatchObject({ state: 'cancelled', scanMesh: true, farMm: 20 })

		measureSurfaceChanges.mockRejectedValue(new Error('out of memory'))
		await changes.run(openModel, earlier, null, { farMm: 20 })
		expect(changes.state.value).toMatchObject({ state: 'error', scanMesh: true, farMm: 20 })
	})

	test('two scans stopped have no far field', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier } = await compare(openModel, scan([1000, 2000, 30]))
		measureScanChanges.mockRejectedValue(new DOMException('stopped', 'AbortError'))

		await changes.run(openModel, earlier, null, { farMm: 20 })

		expect(changes.state.value).toMatchObject({ state: 'cancelled', scanMesh: false, farMm: null })
	})

	test('a size chosen is given to the measure', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier } = await compare(openModel, mesh(), { filename: 'site.ply' })
		answerSurface()

		await changes.run(openModel, earlier, null, { toleranceMm: 2 })

		expect(measureSurfaceChanges.mock.calls[0][2].toleranceMm).toBe(2)
		expect(changes.state.value.automatic).toBe(false)
	})

	test('a far size chosen is given to the measure, and the key is told it, and how many points it left out', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier } = await compare(openModel, mesh(), { filename: 'site.ply' })
		answerSurface({ leftOut: 12, added: [[[0, 0, 0], 0.001]], largestAdded: 0.001, tolerance: 0.0005 })

		await changes.run(openModel, earlier)
		expect(measureSurfaceChanges.mock.calls[0][2].farMm).toBeNull()
		expect(changes.state.value).toMatchObject({ scanMesh: true, farMm: null })

		changes.clear()
		// While it measures, the key already knows it is a scan against a mesh
		const running = changes.run(openModel, earlier, null, { farMm: 20 })
		expect(changes.state.value).toMatchObject({ state: 'running', scanMesh: true, farMm: 20 })
		await running
		expect(measureSurfaceChanges.mock.calls[1][2].farMm).toBe(20)
		expect(changes.state.value).toMatchObject({ scanMesh: true, farMm: 20, leftOut: 12 })
	})

	test('with nothing coloured besides the points left out, they are still drawn grey, and clear takes them', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier, scene } = await compare(openModel, mesh(), { filename: 'site.ply' })
		answerSurface({ far: [[0, 0, -40], [5, 0, -40]] })

		await changes.run(openModel, earlier, null, { farMm: 20 })

		expect(changes.state.value).toMatchObject({ unchanged: true, leftOut: 2 })
		const group = scene.children.find((child) => child.name === 'tdv-scan-changes')
		expect(group.children.map((points) => [points.name, points.geometry.getAttribute('position').count])).toEqual([['tdv-scan-changes-left-out', 2]])
		changes.clear()
		expect(scene.children.find((child) => child.name === 'tdv-scan-changes')).toBeUndefined()
	})

	test('nothing coloured and none left out draws nothing', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier, scene } = await compare(openModel, mesh(), { filename: 'site.ply' })
		answerSurface()

		await changes.run(openModel, earlier, null, { farMm: 20 })

		expect(scene.children.find((child) => child.name === 'tdv-scan-changes')).toBeUndefined()
	})

	test('an open scan is measured against the mesh compared, in the scan\'s own space, outside the mesh as added', async () => {
		const openModel = scan([1000, 2000, 30])
		const { changes, earlier } = await compare(openModel, mesh(), { filename: 'site.ply' })
		answerSurface()

		await changes.run(openModel, earlier)

		expect(measureScanChanges).not.toHaveBeenCalled()
		expect(measureSurfaceChanges).toHaveBeenCalledTimes(1)
		const [points, surfaces, options] = measureSurfaceChanges.mock.calls[0]
		expect(options.sign).toBe(1)
		expect(options.millimetresPerUnit).toBeCloseTo(1000, 6)
		placed(points, options.matrix).forEach((point, i) => point.forEach((value, axis) => expect(value).toBeCloseTo(FILE_POINTS[i][axis] - [1000, 2000, 30][axis], 4)))
		// The mesh in its file's coordinates, shifted by the scan's origin as Overlay lays it
		const box = vertices(new THREE.BoxGeometry(1, 1, 1))
		expect(surfaces).toHaveLength(1)
		triples(surfaces[0].positions).forEach((point, i) => point.forEach((value, axis) => expect(value).toBeCloseTo(box[i][axis] - [1000, 2000, 30][axis], 4)))
	})

	test('an open mesh is measured against the scan compared, the scan placed by Align, with the sign turned round', async () => {
		const openModel = mesh()
		const part = openModel.children[0]
		rememberOwnTransform(part, MOVED_BY.exploded)
		part.position.x += 100
		openModel.updateMatrixWorld(true)
		const { changes, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		answerSurface()
		const placing = new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(5, 0, 0)

		await changes.run(openModel, earlier, placing)

		const [points, surfaces, options] = measureSurfaceChanges.mock.calls[0]
		expect(options.sign).toBe(-1)
		expect(options.millimetresPerUnit).toBeCloseTo(1, 6)
		placed(points, options.matrix).forEach((point, i) => {
			const expected = new THREE.Vector3(...FILE_POINTS[i].map((value, axis) => value - [1000, 2000, 30][axis])).applyMatrix4(placing)
			point.forEach((value, axis) => expect(value).toBeCloseTo(expected.getComponent(axis), 3))
		})
		// The open mesh with its parts together, in its root's own space
		const box = vertices(new THREE.BoxGeometry(1, 1, 1))
		triples(surfaces[0].positions).forEach((point, i) => point.forEach((value, axis) => expect(value).toBeCloseTo(box[i][axis], 4)))
		// And the view keeps them spread
		expect(part.position.x).toBeGreaterThan(99)
	})

	test('what differs is reported in millimetres and drawn over the open mesh, following it', async () => {
		const openModel = mesh()
		const { scene, changes, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		answerSurface({ added: [[[0.5, 0, 0], 0.2]], removed: [[[0, 3, 0], -2]], tolerance: 0.01, largestAdded: 0.2, largestRemoved: 2 })

		await changes.run(openModel, earlier, new THREE.Matrix4())

		expect(changes.state.value).toMatchObject({ state: 'done', progress: 1, tolerance: 0.01, largestAdded: 0.2, largestRemoved: 2, unchanged: false })
		const [group] = extras(scene, openModel, earlier)
		expect(group.children.map((points) => points.geometry.getAttribute('change').count)).toEqual([1, 1])
		openModel.position.set(7, 0, 0)
		openModel.updateMatrixWorld(true)
		changes.sync()
		group.updateMatrixWorld(true)
		expect(group.matrixWorld.equals(openModel.matrixWorld)).toBe(true)

		changes.clear()
		expect(extras(scene, openModel, earlier)).toEqual([])
	})

	test('pointing at a colour over the open mesh reads its change', async () => {
		const openModel = mesh()
		const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		const canvas = document.createElement('canvas')
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
		const at = new THREE.Vector3(0, 3, 0).applyMatrix4(openModel.matrixWorld)
		const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		camera.position.copy(at).add(new THREE.Vector3(0, 0, 40))
		camera.lookAt(at)
		camera.updateMatrixWorld(true)
		const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerSurface({ removed: [[[0, 3, 0], -2]], tolerance: 0.01, largestRemoved: 2 })

		await changes.run(openModel, earlier, new THREE.Matrix4())
		canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
		await new Promise((resolve) => setTimeout(resolve, 50))

		expect(changes.hoverMm.value).toBeCloseTo(-2, 4)
	})

	test('pointing at a point left out reads nothing', async () => {
		const openModel = mesh()
		const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		const canvas = document.createElement('canvas')
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
		const at = new THREE.Vector3(0, 3, 0).applyMatrix4(openModel.matrixWorld)
		const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		camera.position.copy(at).add(new THREE.Vector3(0, 0, 40))
		camera.lookAt(at)
		camera.updateMatrixWorld(true)
		const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerSurface({ far: [[0, 3, 0]], removed: [[[0, -30, 0], -2]], tolerance: 0.01, largestRemoved: 2 })

		await changes.run(openModel, earlier, new THREE.Matrix4(), { farMm: 20 })
		canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
		await new Promise((resolve) => setTimeout(resolve, 50))

		expect(scene.children.find((child) => child.name === 'tdv-scan-changes').children.map((points) => points.name)).toContain('tdv-scan-changes-left-out')
		expect(changes.hoverMm.value).toBeNull()
	})

	test('a point left out nearer the eye does not hide the change of a coloured point behind it', async () => {
		const openModel = mesh()
		const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		const canvas = document.createElement('canvas')
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
		const at = new THREE.Vector3(0, 3, 0).applyMatrix4(openModel.matrixWorld)
		const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		camera.position.copy(at).add(new THREE.Vector3(0, 0, 40))
		camera.lookAt(at)
		camera.updateMatrixWorld(true)
		const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerSurface({ far: [[0, 3, 5]], removed: [[[0, 3, 0], -2]], tolerance: 0.01, largestRemoved: 2 })

		await changes.run(openModel, earlier, new THREE.Matrix4(), { farMm: 20 })
		canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
		await new Promise((resolve) => setTimeout(resolve, 50))

		expect(changes.hoverMm.value).toBeCloseTo(-2, 4)
	})

	test('with only points left out, there is nothing to read, and the pointer is not followed', async () => {
		const openModel = mesh()
		const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		const canvas = document.createElement('canvas')
		const listen = jest.spyOn(canvas, 'addEventListener')
		const changes = useVersionChanges({ scene: () => scene, camera: () => new THREE.PerspectiveCamera(), renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerSurface({ far: [[0, 3, 0]] })

		await changes.run(openModel, earlier, new THREE.Matrix4(), { farMm: 20 })

		expect(scene.children.find((child) => child.name === 'tdv-scan-changes')).toBeDefined()
		expect(listen).not.toHaveBeenCalledWith('pointermove', expect.anything())
	})

	test('pointing beside a colour over an open mesh scaled by its loader still reads it', async () => {
		const openModel = mesh()
		// An FBX in centimetres, say: the loader scales its root
		openModel.scale.setScalar(0.01)
		openModel.updateMatrixWorld(true)
		const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		const canvas = document.createElement('canvas')
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
		const at = new THREE.Vector3(0, 3, 0).applyMatrix4(openModel.matrixWorld)
		const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		camera.position.copy(at).add(new THREE.Vector3(0, 0, 40))
		camera.lookAt(at)
		camera.updateMatrixWorld(true)
		const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerSurface({ removed: [[[0, 3, 0], -2]], tolerance: 0.01, largestRemoved: 2 })

		await changes.run(openModel, earlier, new THREE.Matrix4())
		// Three pixels to the side of the point: within the six the pointer reads
		canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 53, clientY: 50 }))
		await new Promise((resolve) => setTimeout(resolve, 50))

		expect(changes.hoverMm.value).toBeCloseTo(-0.02, 6)
	})

	test('pointing well away from a colour over an open mesh scaled by its loader reads nothing', async () => {
		const openModel = mesh()
		openModel.scale.setScalar(0.01)
		openModel.updateMatrixWorld(true)
		const { scene, earlier } = await compare(openModel, scan([1000, 2000, 30]), { filename: 'part.ply', mmPerUnit: 1 })
		const canvas = document.createElement('canvas')
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
		const at = new THREE.Vector3(0, 3, 0).applyMatrix4(openModel.matrixWorld)
		const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
		camera.position.copy(at).add(new THREE.Vector3(0, 0, 40))
		camera.lookAt(at)
		camera.updateMatrixWorld(true)
		const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerSurface({ removed: [[[0, 3, 0], -2]], tolerance: 0.01, largestRemoved: 2 })

		await changes.run(openModel, earlier, new THREE.Matrix4())
		// Twenty pixels to the side: past the six the pointer reads, in the scaled root too
		canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 70, clientY: 50 }))
		await new Promise((resolve) => setTimeout(resolve, 50))

		expect(changes.hoverMm.value).toBeNull()
	})
})
