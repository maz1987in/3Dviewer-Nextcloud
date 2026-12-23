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
