/**
 * Compare's "Changes": the open model coloured where it differs from the earlier version.
 * The earlier version is measured where Overlay would put it, whether or not Overlay is on;
 * the colours are drawn in the scene beside the model, never in it; and everything is let
 * go of when the comparison ends.
 */
import * as THREE from 'three'
import { useComparison } from '../../../src/composables/useComparison.js'
import { useVersionChanges } from '../../../src/composables/useVersionChanges.js'
import { measureChanges } from '../../../src/printCheck/printCheckClient.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { fetchVersion } from '../../../src/utils/fileVersions.js'
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { centerObject } from '../../../src/utils/three-utils.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))
jest.mock('../../../src/printCheck/printCheckClient.js', () => ({ measureChanges: jest.fn() }))

const VERSION = { id: '1', url: '/v/1', mtime: 1000, size: 1, label: null, author: null }

/** A cube of side `size` from `min`, as a mesh with its own material. */
function cube(min, size = 1) {
	const geometry = new THREE.BoxGeometry(size, size, size)
	geometry.translate(min[0] + size / 2, min[1] + size / 2, min[2] + size / 2)
	return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
}

/** A model as the loader hands it over: a group of parts, centred on its own box. */
function loadedModel(...parts) {
	const root = new THREE.Group()
	parts.forEach((part) => root.add(part))
	root.updateMatrixWorld(true)
	centerObject(root)
	root.updateMatrixWorld(true)
	return root
}

/** The open model and an earlier version, side by side as Compare lays them out. */
async function compare(openModel, versionModel, { mmPerUnit = 1 } = {}) {
	const scene = new THREE.Scene()
	scene.add(openModel)
	fetchVersion.mockResolvedValue(new ArrayBuffer(1))
	loadModelByExtension.mockResolvedValue({ object3D: versionModel, animations: [] })
	const comparison = useComparison()
	await comparison.loadComparisonModelFromVersion(VERSION, { fileId: 1, filename: 'a.stl', dirPath: '/' }, { THREE, scene, hasDraco: false, hasKtx2: false })
	comparison.fitBothModelsToView(openModel, comparison.comparisonModel.value, jest.fn(), scene)
	const changes = useVersionChanges({ scene: () => scene, camera: () => null, renderer: () => null, mmPerUnit: () => mmPerUnit })
	return { scene, comparison, changes, earlier: comparison.comparisonModel.value }
}

/** Objects in the scene that are neither model. */
function extras(scene, ...models) {
	return scene.children.filter((child) => !models.includes(child))
}

/** What the worker would answer: every vertex `value` from the earlier surface. */
function answerAll(value, largest = Math.abs(value)) {
	measureChanges.mockImplementation((current, earlier, { onProgress }) => {
		onProgress?.(1, 1)
		return Promise.resolve({
			distance: current.map((part) => new Float32Array(part.positions.length / 3).fill(value)),
			largestAdded: value > 0 ? largest : 0,
			largestRemoved: value < 0 ? largest : 0,
		})
	})
}

beforeEach(() => jest.clearAllMocks())

test('the earlier version is measured where Overlay would put it, though the two are side by side', async () => {
	const openModel = loadedModel(cube([0, 0, 0]), cube([3, 0, 0]))
	const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	answerAll(0)
	// Side by side, the earlier version is somewhere else entirely
	expect(new THREE.Box3().setFromObject(earlier).intersectsBox(new THREE.Box3().setFromObject(openModel))).toBe(false)

	await changes.run(openModel, earlier)

	const [current, previous] = measureChanges.mock.calls[0]
	expect(current).toHaveLength(2)
	expect(previous).toHaveLength(1)
	// The shared cube is the same cube: the same place, vertex for vertex
	expect([...previous[0].positions].map((value) => +value.toFixed(5))).toEqual([...current[0].positions].map((value) => +value.toFixed(5)))
})

test('a moved and turned open model is measured as shown, the earlier version with it', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	openModel.rotation.set(0.3, 1.1, 0)
	openModel.position.set(4, 5, 6)
	openModel.updateMatrixWorld(true)
	answerAll(0)

	await changes.run(openModel, earlier)

	const [[current], [previous]] = measureChanges.mock.calls[0]
	for (let i = 0; i < current.positions.length; i++) {
		expect(previous.positions[i]).toBeCloseTo(current.positions[i], 5)
	}
})

test('a run colours the model from the scene, and reports the largest changes in millimetres', async () => {
	const openModel = loadedModel(cube([0, 0, 0], 10))
	const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0], 10)), { mmPerUnit: 25.4 })
	answerAll(0.5)

	await changes.run(openModel, earlier)

	expect(changes.state.value).toMatchObject({ state: 'done', progress: 1 })
	expect(changes.state.value.largestAdded).toBeCloseTo(12.7, 6)
	expect(changes.state.value.largestRemoved).toBe(0)
	// 0.05% of a 10-inch cube's diagonal, in millimetres
	expect(changes.state.value.tolerance).toBeCloseTo(Math.sqrt(300) * 5e-4 * 25.4, 6)
	const drawn = extras(scene, openModel, earlier)
	expect(drawn).toHaveLength(1)
	expect(drawn[0].userData.viewerOverlay).toBe(true)
	expect([...drawn[0].geometry.attributes.change.array].every((value) => value === 0.5)).toBe(true)
	// Nothing was added to either model
	let meshes = 0
	openModel.traverse((child) => { if (child.isMesh) meshes++ })
	expect(meshes).toBe(1)
})

test('the change under the pointer, in millimetres, blended across the face', async () => {
	const openModel = loadedModel(cube([0, 0, 0], 10))
	const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0], 10)))
	answerAll(-2)
	await changes.run(openModel, earlier)
	const mesh = openModel.children[0]
	const raycaster = new THREE.Raycaster(new THREE.Vector3(0.5, 0.5, 50), new THREE.Vector3(0, 0, -1))
	const [hit] = raycaster.intersectObject(mesh)

	expect(changes.changeAt(hit)).toBeCloseTo(-2, 6)
	expect(changes.changeAt({ object: new THREE.Mesh(), faceIndex: 0, point: new THREE.Vector3() })).toBeNull()
	expect(changes.changeAt(null)).toBeNull()
})

test('an unchanged model says so, and draws nothing', async () => {
	const openModel = loadedModel(cube([0, 0, 0], 10))
	const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0], 10)))
	answerAll(0.0001)

	await changes.run(openModel, earlier)

	expect(changes.state.value).toMatchObject({ state: 'done', unchanged: true })
	expect(extras(scene, openModel, earlier)).toHaveLength(0)
})

test('cancel stops the run and leaves nothing behind', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	measureChanges.mockImplementation((current, previous, { signal }) => new Promise((resolve, reject) => {
		signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')))
	}))

	const running = changes.run(openModel, earlier)
	expect(changes.state.value.state).toBe('running')
	changes.cancel()
	await running

	expect(changes.state.value.state).toBe('cancelled')
	expect(extras(scene, openModel, earlier)).toHaveLength(0)
})

test('a failed run says so', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	measureChanges.mockRejectedValue(new Error('out of memory'))

	await changes.run(openModel, earlier)

	expect(changes.state.value.state).toBe('error')
})

test('clear takes the colours away, and a run that finishes after it draws nothing', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	answerAll(1)
	await changes.run(openModel, earlier)
	expect(extras(scene, openModel, earlier)).toHaveLength(1)

	changes.clear()
	expect(extras(scene, openModel, earlier)).toHaveLength(0)
	expect(changes.state.value.state).toBe('idle')

	let finish
	measureChanges.mockImplementation((current) => new Promise((resolve) => {
		finish = () => resolve({ distance: current.map((part) => new Float32Array(part.positions.length / 3).fill(1)), largestAdded: 1, largestRemoved: 0 })
	}))
	const late = changes.run(openModel, earlier)
	changes.clear()
	finish()
	await late
	expect(extras(scene, openModel, earlier)).toHaveLength(0)
	expect(changes.state.value.state).toBe('idle')
})

test('the colours hide with the open model', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	answerAll(1)
	await changes.run(openModel, earlier)
	const [drawn] = extras(scene, openModel, earlier)

	openModel.visible = false
	changes.sync()

	expect(drawn.visible).toBe(false)
})

test('pointing at the coloured model reads the change there, until the colours go', async () => {
	const openModel = loadedModel(cube([0, 0, 0], 10))
	const scene = new THREE.Scene()
	scene.add(openModel)
	fetchVersion.mockResolvedValue(new ArrayBuffer(1))
	loadModelByExtension.mockResolvedValue({ object3D: loadedModel(cube([0, 0, 0], 10)), animations: [] })
	const comparison = useComparison()
	await comparison.loadComparisonModelFromVersion(VERSION, { fileId: 1, filename: 'a.stl', dirPath: '/' }, { THREE, scene, hasDraco: false, hasKtx2: false })
	const canvas = document.createElement('canvas')
	canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
	const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
	camera.position.set(0, 0, 40)
	camera.lookAt(0, 0, 0)
	camera.updateMatrixWorld(true)
	const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 2 })
	answerAll(0.25)
	const point = () => canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
	const frame = () => new Promise((resolve) => setTimeout(resolve, 50))

	expect(changes.hoverMm.value).toBeNull()
	await changes.run(openModel, comparison.comparisonModel.value)
	point()
	await frame()
	expect(changes.hoverMm.value).toBeCloseTo(0.5, 6)

	canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 1, clientY: 1 }))
	await frame()
	expect(changes.hoverMm.value).toBeNull()

	changes.clear()
	point()
	await frame()
	expect(changes.hoverMm.value).toBeNull()
})

test('given a placing, as after Align, the earlier version is measured where that puts it', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
	answerAll(0)
	const placing = new THREE.Matrix4().makeTranslation(3, 0, 0)

	await changes.run(openModel, earlier, placing)

	const [current, before] = measureChanges.mock.calls[0]
	const shift = (part) => Array.from(part.positions).filter((_, i) => i % 3 === 0)
	shift(before[0]).forEach((x, i) => expect(x).toBeCloseTo(shift(current[0])[i] + 3, 4))
})

test('a size chosen, in millimetres, is the smallest change coloured, whatever the model\'s own unit', async () => {
	const openModel = loadedModel(cube([0, 0, 0]))
	// Inches: a change of 0.1 inch is 2.54 mm
	const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])), { mmPerUnit: 25.4 })
	answerAll(0.1)

	await changes.run(openModel, earlier)
	expect(changes.state.value).toMatchObject({ state: 'done', unchanged: false, automatic: true })

	changes.clear()
	await changes.run(openModel, earlier, null, { toleranceMm: 3 })
	expect(changes.state.value).toMatchObject({ state: 'done', unchanged: true, automatic: false })
	expect(changes.state.value.tolerance).toBeCloseTo(3, 9)

	changes.clear()
	await changes.run(openModel, earlier, null, { toleranceMm: 2 })
	expect(changes.state.value).toMatchObject({ unchanged: false, automatic: false })
	expect(changes.state.value.tolerance).toBeCloseTo(2, 9)
})

test('a terrain from a DXF is compared by its surface, not its survey points or its text', async () => {
	const at = (z) => [[0, 0, 0], [10, 0, 0], [10, 10, z]]
	const survey = (z) => {
		const root = buildDrawing({
			flat: false,
			layers: new Map([['TERRAIN', true], ['SURVEY', true]]),
			unit: 1000,
			primitives: [
				{ type: 'TRIANGLE', layer: 'TERRAIN', color: 0xffffff, vertices: at(z) },
				{ type: 'POINT', layer: 'SURVEY', color: 0xffffff, vertices: [[80, 5, 1]] },
				{ type: 'TRIANGLE', layer: 'SURVEY', color: 0xffffff, vertices: [[80, 5, 1], [81, 5, 1], [80, 6, 1]], drafting: true },
			],
		})
		return loadedModel(root)
	}
	const openModel = survey(5)
	const { changes, comparison, earlier } = await compare(openModel, survey(4))
	answerAll(1)

	await changes.run(openModel, earlier)

	expect(changes.state.value.state).toBe('done')
	const [current, before] = measureChanges.mock.calls[0]
	expect([current, before].map((parts) => parts.map(({ positions }) => positions.length))).toEqual([[9], [9]])
	const { original, comparison: compared } = comparison.computeDiffStats(openModel, 'survey.dxf')
	expect([original, compared]).toMatchObject([{ faces: 1, meshes: 1, points: 0 }, { faces: 1, meshes: 1, points: 0 }])
	expect(original.bbox.x).toBeCloseTo(10)
})

describe('a model drawn otherwise than its geometry has it', () => {
	/** Signed volume of a part as it is measured: positive when its faces point out. */
	const volumeOf = ({ positions, index }) => {
		const at = (i) => new THREE.Vector3().fromArray(positions, index[i] * 3)
		let volume = 0
		for (let i = 0; i < index.length; i += 3) {
			volume += at(i).dot(at(i + 1).cross(at(i + 2))) / 6
		}
		return volume
	}

	test('a mirrored part faces out in both versions, so added is not taken for removed', async () => {
		const left = cube([0, 0, 0], 2)
		const right = cube([3, 0, 0], 2)
		left.scale.x = -1
		const earlierLeft = cube([0, 0, 0], 2)
		earlierLeft.scale.x = -1
		const openModel = loadedModel(left, right)
		const { changes, earlier } = await compare(openModel, loadedModel(earlierLeft, cube([3, 0, 0], 2)))
		answerAll(0)

		await changes.run(openModel, earlier)

		const [current, previous] = measureChanges.mock.calls[0]
		for (const part of [...current, ...previous]) {
			expect(volumeOf(part)).toBeCloseTo(8, 4)
		}
	})

	test('every copy of a repeated part is measured, coloured and read on its own', async () => {
		const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 2)
		copies.setMatrixAt(0, new THREE.Matrix4())
		copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(4, 0, 0))
		const openModel = loadedModel(copies)
		const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0])))
		measureChanges.mockImplementation((current) => Promise.resolve({
			distance: current.map((part, i) => new Float32Array(part.positions.length / 3).fill(i)), largestAdded: 1, largestRemoved: 0,
		}))

		await changes.run(openModel, earlier)

		expect(measureChanges.mock.calls[0][0]).toHaveLength(2)
		const drawn = extras(scene, openModel, earlier)
		expect(drawn.map((overlay) => overlay.geometry.attributes.change.array[0])).toEqual([0, 1])
		openModel.updateMatrixWorld(true)
		const second = new THREE.Vector3(4.2, 0.1, 0.5).applyMatrix4(copies.matrixWorld)
		const ray = new THREE.Raycaster(second.clone().add(new THREE.Vector3(0, 0, 9)), new THREE.Vector3(0, 0, -1))
		const [hit] = ray.intersectObject(copies)
		expect(hit.instanceId).toBe(1)
		expect(changes.changeAt(hit)).toBeCloseTo(1, 6)
	})
})
