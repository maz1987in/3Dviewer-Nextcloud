/**
 * Side by side: Compare stands the open model and the compared one on the grid, one to the
 * left of the middle and one to the right, wherever each file's own coordinates put them.
 */
import * as THREE from 'three'
import { useComparison } from '../../../src/composables/useComparison.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { getFileIdByPath } from '../../../src/loaders/multiFileHelpers.js'
import { centerObject } from '../../../src/utils/three-utils.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))

/** A box from `min`, `size` along each axis, as a loader hands it over: its root at the file's origin. */
function model(min, size) {
	const geometry = new THREE.BoxGeometry(...size)
	geometry.translate(...min.map((value, axis) => value + size[axis] / 2))
	const root = new THREE.Group()
	root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()))
	return root
}

/** The open model and another file's, loaded and laid out as Compare does. */
async function beside(open, compared, { filename = 'other.stl', openMmPerUnit } = {}) {
	const scene = new THREE.Scene()
	scene.add(open)
	getFileIdByPath.mockResolvedValue({ id: 7 })
	global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: { get: () => null }, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) })
	loadModelByExtension.mockResolvedValue({ object3D: compared, animations: [] })
	const comparison = useComparison()
	await comparison.loadComparisonModelFromPath(`/models/${filename}`, { THREE, scene, hasDraco: false, hasKtx2: false })
	const fitBoth = (mmPerUnit = openMmPerUnit) => comparison.fitBothModelsToView(open, comparison.comparisonModel.value, jest.fn(), scene, mmPerUnit)
	fitBoth()
	return { scene, comparison, fitBoth }
}

function worldBox(object) {
	object.updateMatrixWorld(true)
	return new THREE.Box3().setFromObject(object)
}

beforeEach(() => jest.clearAllMocks())

test('two files with far apart coordinates stand beside each other, about the middle of the grid', async () => {
	const open = model([460, 10, 280], [80, 20, 40])
	const { comparison } = await beside(open, model([-5000, -30, 90], [60, 10, 30]))

	const openBox = worldBox(open)
	const comparedBox = worldBox(comparison.comparisonModel.value)
	// One and a half times the largest size between their middles
	expect(openBox.getCenter(new THREE.Vector3()).toArray()).toEqual([expect.closeTo(-60, 4), expect.closeTo(10, 4), expect.closeTo(0, 4)])
	expect(comparedBox.getCenter(new THREE.Vector3()).toArray()).toEqual([expect.closeTo(60, 4), expect.closeTo(5, 4), expect.closeTo(0, 4)])
	expect(openBox.min.y).toBeCloseTo(0, 4)
	expect(comparedBox.min.y).toBeCloseTo(0, 4)
})

test('Fit Both leaves both models on the grid however often it is pressed', async () => {
	const open = model([0, 0, 0], [100, 10, 60])
	const compared = model([0, 0, 0], [100, 10, 60])
	// As a loader that centres its model hands it over: its base under the grid
	centerObject(compared)
	const { comparison, fitBoth } = await beside(open, compared)
	const first = worldBox(comparison.comparisonModel.value)
	expect(first.min.y).toBeCloseTo(0, 4)

	for (let press = 0; press < 3; press++) {
		fitBoth()
		const box = worldBox(comparison.comparisonModel.value)
		expect(box.min.distanceTo(first.min)).toBeLessThan(1e-4)
		expect(worldBox(open).min.y).toBeCloseTo(0, 4)
	}
})

const sizeOf = (object) => worldBox(object).getSize(new THREE.Vector3()).toArray()

test('a file in metres stands beside one in millimetres at its true size, and the table still agrees', async () => {
	const open = model([0, 0, 0], [60, 20, 40])
	const { comparison, fitBoth } = await beside(open, model([0, 0, 0], [0.06, 0.02, 0.04]), { filename: 'same.glb', openMmPerUnit: 1 })

	const shown = [expect.closeTo(60, 3), expect.closeTo(20, 3), expect.closeTo(40, 3)]
	expect(sizeOf(comparison.comparisonModel.value)).toEqual(shown)
	const table = comparison.computeDiffStats(open, 'part.stl', 1)
	expect(table.comparison.bbox.x).toBeCloseTo(60, 3)
	expect(table.delta.bboxDiagonal).toBeCloseTo(0, 3)

	// Laid out again, it keeps that size
	fitBoth()
	expect(sizeOf(comparison.comparisonModel.value)).toEqual(shown)
})

test('millimetres written into a glTF stand beside the same part by their numbers, and the table keeps its unit', async () => {
	const open = model([0, 0, 0], [60, 20, 40])
	const { comparison, fitBoth } = await beside(open, model([0, 0, 0], [60, 20, 45]), { filename: 'same.glb', openMmPerUnit: 1 })

	const shown = [expect.closeTo(60, 3), expect.closeTo(20, 3), expect.closeTo(45, 3)]
	expect(sizeOf(comparison.comparisonModel.value)).toEqual(shown)
	expect(comparison.computeDiffStats(open, 'part.stl', 1).comparison.bbox.x).toBeCloseTo(60000, 1)

	fitBoth()
	expect(sizeOf(comparison.comparisonModel.value)).toEqual(shown)
})

test('a unit chosen for the open file changes how large the other stands beside it', async () => {
	const open = model([0, 0, 0], [2, 2, 2])
	const { comparison, fitBoth } = await beside(open, model([0, 0, 0], [50.8, 50.8, 50.8]), { openMmPerUnit: 1 })
	expect(sizeOf(comparison.comparisonModel.value)[0]).toBeCloseTo(50.8, 4)

	// The open file was in inches: the two are the same size
	comparison.setFileUnit('in')
	fitBoth(25.4)

	expect(sizeOf(comparison.comparisonModel.value)[0]).toBeCloseTo(2, 4)
	expect(comparison.computeDiffStats(open, 'part.stl', 25.4).delta.bbox.x).toBeCloseTo(0, 4)
})

describe('leaving Compare', () => {
	/** An open model placed on the grid by the viewer, compared and laid out. */
	async function compared() {
		const open = model([500, 300, 60], [80, 20, 40])
		open.position.set(-540, -300, -80)
		return { open, ...await beside(open, model([0, 0, 0], [80, 20, 40])) }
	}

	test('puts the open model back where it was, and shows it again', async () => {
		const { open, comparison, fitBoth } = await compared()
		expect(open.position.x).not.toBeCloseTo(-540, 1)
		comparison.toggleOriginalModel(open)
		// Fit Both is not where it was before
		fitBoth()

		comparison.clearComparison()

		expect(open.position.toArray()).toEqual([-540, -300, -80])
		expect(open.visible).toBe(true)
	})

	test('keeps a move made while comparing', async () => {
		const { open, comparison } = await compared()
		open.position.x += 7
		open.rotation.y = 0.5

		comparison.clearComparison()

		expect(open.position.toArray()).toEqual([expect.closeTo(-533, 6), expect.closeTo(-300, 6), expect.closeTo(-80, 6)])
		expect(open.rotation.y).toBe(0.5)
	})

	test('leaves a model that Reset has already put back where it is', async () => {
		const { open, comparison } = await compared()
		open.position.set(-540, -300, -80)

		comparison.clearComparison()

		expect(open.position.toArray()).toEqual([-540, -300, -80])
	})

	test('goes back to where a scan was put when it was turned meanwhile', async () => {
		const { open, comparison, fitBoth } = await compared()
		open.position.set(1, 2, 3)
		comparison.rememberOpenPlace(open)
		fitBoth()

		comparison.clearComparison()

		expect(open.position.toArray()).toEqual([1, 2, 3])
	})

	test('leaves a model alone that was never laid out', () => {
		const comparison = useComparison()
		expect(() => comparison.clearComparison()).not.toThrow()
	})
})
