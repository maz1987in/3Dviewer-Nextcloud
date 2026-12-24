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
	// Onto its front face, off the edge between the face's two triangles
	const { x, y } = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3())
	const raycaster = new THREE.Raycaster(new THREE.Vector3(x + 1, y + 2, 50), new THREE.Vector3(0, 0, -1))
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

describe('what the faces between the vertices, and the earlier surface, show', () => {
	const { measureChanges: measure } = jest.requireActual('../../../src/compare/versionChanges.js')
	/** The worker's own measuring. */
	const answerTruly = () => measureChanges.mockImplementation((current, earlier, { tolerance }) => Promise.resolve(measure(current, earlier, { tolerance })))
	const drawnOf = (scene, ...models) => {
		const drawn = extras(scene, ...models)
		return { colours: drawn.filter((object) => object.name !== 'tdv-changes-gone'), gone: drawn.find((object) => object.name === 'tdv-changes-gone') }
	}
	/** A cube of 10 whose top is 2 lower than the earlier one's: every corner is on the old surface. */
	const lower = () => {
		const geometry = new THREE.BoxGeometry(10, 8, 10)
		geometry.translate(5, 4, 5)
		return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
	}
	const reach = (object) => new THREE.Box3().setFromObject(object, true)

	test('a part cut finer for its colours is drawn on itself, moved as it is, and let go of whole', async () => {
		const mesh = lower()
		mesh.scale.setScalar(2)
		mesh.rotation.set(0, 0.4, 0)
		const openModel = loadedModel(mesh)
		const before = cube([0, 0, 0], 10)
		before.scale.copy(mesh.scale)
		before.rotation.copy(mesh.rotation)
		const { scene, changes, earlier } = await compare(openModel, loadedModel(before))
		answerTruly()

		await changes.run(openModel, earlier)
		changes.sync()

		const { colours: [colours] } = drawnOf(scene, openModel, earlier)
		const { position, change, normal } = colours.geometry.attributes
		expect(position.count).toBeGreaterThan(mesh.geometry.attributes.position.count)
		expect(change.count).toBe(position.count)
		expect(normal).toBeUndefined()
		expect(colours.geometry.index).not.toBe(mesh.geometry.index)
		expect(mesh.geometry.index.count).toBe(36)
		expect(reach(colours).min.distanceTo(reach(mesh).min)).toBeLessThan(1e-4)
		expect(reach(colours).max.distanceTo(reach(mesh).max)).toBeLessThan(1e-4)

		const indexes = []
		colours.geometry.addEventListener('dispose', () => indexes.push(colours.geometry.index))
		changes.clear()
		// Still there as it is disposed, so that its buffer goes too
		expect(indexes).toEqual([expect.objectContaining({ isBufferAttribute: true })])
		expect(mesh.geometry.attributes.position).toBeDefined()
	})

	test('a mirrored part cut finer, and what it lost, are drawn facing out', async () => {
		const mesh = lower()
		const before = cube([0, 0, 0], 10)
		mesh.scale.x = -1
		before.scale.x = -1
		const openModel = loadedModel(mesh)
		const { scene, changes, earlier } = await compare(openModel, loadedModel(before))
		answerTruly()
		await changes.run(openModel, earlier)

		const { colours: [colours], gone } = drawnOf(scene, openModel, earlier)
		/** How much of an object's surface faces up, less what faces down, where it is drawn. */
		const up = ({ geometry: { index, attributes: { position } }, matrixWorld }) => {
			const at = (i) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i)).applyMatrix4(matrixWorld)
			let area = 0
			for (let i = 0; i < index.count; i += 3) {
				const a = at(i)
				const y = at(i + 1).sub(a).cross(at(i + 2).sub(a)).y / 2
				area += a.y > reach(mesh).min.y + 1 ? y : 0
			}
			// three.js draws the other side of what its place mirrors
			return matrixWorld.determinant() < 0 ? -area : area
		}
		expect(colours.geometry.attributes.position.count).toBeGreaterThan(mesh.geometry.attributes.position.count)
		expect(up(colours)).toBeCloseTo(100, 3)
		expect(up(gone)).toBeCloseTo(100, 3)
	})

	test('what was taken away is drawn where it was, moves and hides with the model, and goes with the colours', async () => {
		const openModel = loadedModel(lower())
		const { scene, changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0], 10)))
		answerTruly()
		await changes.run(openModel, earlier)
		changes.sync()

		expect(changes.state.value).toMatchObject({ state: 'done', unchanged: false })
		expect(changes.state.value.largestRemoved).toBeCloseTo(2, 3)
		const { gone } = drawnOf(scene, openModel, earlier)
		expect(gone.userData.viewerOverlay).toBe(true)
		const top = reach(openModel).max.y
		expect(reach(gone).max.y).toBeCloseTo(top + 2, 3)

		openModel.position.y += 7
		openModel.updateMatrixWorld(true)
		openModel.visible = false
		changes.sync()
		expect(reach(gone).max.y).toBeCloseTo(top + 9, 3)
		expect(gone.visible).toBe(false)

		changes.clear()
		expect(extras(scene, openModel, earlier)).toHaveLength(0)
	})

	test('the change at a point is that of the piece it is in, not the whole face\'s corners', async () => {
		const mesh = lower()
		const openModel = loadedModel(mesh)
		const { changes, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0], 10)))
		answerTruly()
		await changes.run(openModel, earlier)

		const { max, min } = reach(mesh)
		const down = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]
		// In the middle of the top the old top is 2 away; near its side, the side is nearer
		expect(changes.changeAt(down((min.x + max.x) / 2 + 0.3, (min.z + max.z) / 2))).toBeCloseTo(-2, 3)
		expect(changes.changeAt(down(max.x - 1, (min.z + max.z) / 2))).toBeCloseTo(-1, 3)
	})

	test('pointing at what was taken away reads how far it stood off', async () => {
		const openModel = loadedModel(cube([0, 0, 0], 10))
		const { scene, comparison, earlier } = await compare(openModel, loadedModel(cube([0, 0, 0], 10), cube([20, 0, 0], 4)))
		const canvas = document.createElement('canvas')
		canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 })
		const placed = openModel.localToWorld(new THREE.Vector3(22, 2, 2))
		const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 1000)
		camera.position.copy(placed).add(new THREE.Vector3(0, 0, 60))
		camera.lookAt(placed)
		camera.updateMatrixWorld(true)
		const changes = useVersionChanges({ scene: () => scene, camera: () => camera, renderer: () => ({ domElement: canvas }), mmPerUnit: () => 1 })
		answerTruly()
		await changes.run(openModel, comparison.comparisonModel.value ?? earlier)
		changes.sync()

		canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 50, clientY: 50 }))
		await new Promise((resolve) => setTimeout(resolve, 50))
		// The separate part's near face, 10 to 14 from the cube
		expect(changes.hoverMm.value).toBeLessThan(-9.9)
		expect(changes.hoverMm.value).toBeGreaterThan(-14.1)
	})
})
