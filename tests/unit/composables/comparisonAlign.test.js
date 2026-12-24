/**
 * Align: where the compared model fits the open one, found by the fit in the worker, held as
 * a matrix from the compared root's space into the open root's, and used by Overlay instead
 * of the files' own coordinates. Units are each file's own, so a model in inches lies on one
 * in millimetres at its true size.
 */
import * as THREE from 'three'
import { useComparison } from '../../../src/composables/useComparison.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { fetchVersion } from '../../../src/utils/fileVersions.js'
import { centerObject } from '../../../src/utils/three-utils.js'
import { alignModels } from '../../../src/printCheck/printCheckClient.js'
import { MOVED_BY, rememberOwnTransform } from '../../../src/utils/viewerTransforms.js'
import { getFileIdByPath } from '../../../src/loaders/multiFileHelpers.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))
jest.mock('../../../src/printCheck/printCheckClient.js', () => ({ alignModels: jest.fn() }))

const VERSION = { id: '1', url: '/v/1', mtime: 1000, size: 1, label: null, author: null }

/** A model as the loader hands it over: a unit cube from `min`, centred on its own box. */
function model(min) {
	const geometry = new THREE.BoxGeometry(1, 1, 1)
	geometry.translate(min[0] + 0.5, min[1] + 0.5, min[2] + 0.5)
	const root = new THREE.Group()
	root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()))
	root.updateMatrixWorld(true)
	centerObject(root)
	root.updateMatrixWorld(true)
	return root
}

/** The open model and a compared one, side by side as Compare lays them out. */
async function compare(openModel, comparedModel, { fileUnit = null, filename = 'a.stl' } = {}) {
	const scene = new THREE.Scene()
	scene.add(openModel)
	fetchVersion.mockResolvedValue(new ArrayBuffer(1))
	loadModelByExtension.mockResolvedValue({ object3D: comparedModel, animations: [] })
	const comparison = useComparison()
	await comparison.loadComparisonModelFromVersion(VERSION, { fileId: 1, filename, dirPath: '/' }, { THREE, scene, fileUnit })
	comparison.fitBothModelsToView(openModel, comparison.comparisonModel.value, jest.fn(), scene)
	return { scene, comparison }
}

/** The fit the worker would find: a column-major matrix in millimetres */
function fits(matrix, { median = 0.1, inliers = 1, refused = false } = {}) {
	alignModels.mockImplementation((source, target, { onProgress }) => {
		onProgress?.(1, 1)
		return Promise.resolve({ matrix: matrix.toArray(), median, inliers, refused })
	})
}

/** Every vertex of a model, in the world */
function vertices(root) {
	root.updateMatrixWorld(true)
	const out = []
	root.traverse((child) => {
		if (child.isMesh) {
			const position = child.geometry.attributes.position
			for (let i = 0; i < position.count; i++) {
				out.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld))
			}
		}
	})
	return out
}

/** The size of points along each axis */
function extent(points) {
	const box = new THREE.Box3()
	for (let i = 0; i < points.length; i += 3) {
		box.expandByPoint(new THREE.Vector3(points[i], points[i + 1], points[i + 2]))
	}
	return box.getSize(new THREE.Vector3())
}

beforeEach(() => jest.clearAllMocks())

test('the gap nearly all the points are within is kept with a fit just found, and not with one saved', async () => {
	const openModel = model([10, 0, 0])
	const { comparison } = await compare(openModel, model([10, 0, 0]))
	alignModels.mockResolvedValue({ matrix: new THREE.Matrix4().toArray(), median: 0.1, most: 1.5, inliers: 1, refused: false })
	await comparison.align(openModel, { openMmPerUnit: 1 })
	expect(comparison.alignMostMm.value).toBe(1.5)

	comparison.applyAlignment(openModel, { matrix: new THREE.Matrix4().toArray(), medianMm: 0.1, openScale: 1, sameUnit: true, openMmPerUnit: 1 })
	expect(comparison.alignMedianMm.value).toBe(0.1)
	expect(comparison.alignMostMm.value).toBeNull()
})

test('aligning puts the compared model where the fit says, and Overlay lays it there', async () => {
	const openModel = model([10, 0, 0])
	const { scene, comparison } = await compare(openModel, model([10, 0, 0]))
	fits(new THREE.Matrix4().makeTranslation(2, 0, 0))

	const result = await comparison.align(openModel, { openMmPerUnit: 1 })

	expect(result.refused).toBe(false)
	expect(comparison.aligned.value).toBe(true)
	expect(comparison.alignMedianMm.value).toBeCloseTo(0.1, 6)
	comparison.setOverlay(true, openModel, null, scene)
	const open = vertices(openModel)
	vertices(comparison.comparisonModel.value).forEach((v, i) => {
		expect(v.x).toBeCloseTo(open[i].x + 2, 4)
		expect(v.y).toBeCloseTo(open[i].y, 4)
		expect(v.z).toBeCloseTo(open[i].z, 4)
	})
})

test('each model is fitted in millimetres of its own unit, and lies on the other at its true size', async () => {
	const openModel = model([0, 0, 0])
	const { scene, comparison } = await compare(openModel, model([0, 0, 0]), { fileUnit: 'in' })
	fits(new THREE.Matrix4())

	await comparison.align(openModel, { openMmPerUnit: 1 })

	const [source, target] = alignModels.mock.calls[0]
	expect(extent(source).x).toBeCloseTo(25.4, 3)
	expect(extent(target).x).toBeCloseTo(1, 4)
	comparison.setOverlay(true, openModel, null, scene)
	const box = new THREE.Box3().setFromObject(comparison.comparisonModel.value)
	expect(box.getSize(new THREE.Vector3()).x).toBeCloseTo(25.4, 3)
})

test('a USDZ stage in centimetres is fitted in millimetres, though its loader scaled it into metres', async () => {
	const openModel = model([0, 0, 0])
	// A 10 cm cube, scaled by its stage's 0.01 into metres as the USDZ loader does
	const stage = new THREE.Group()
	stage.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshStandardMaterial()))
	stage.scale.setScalar(0.01)
	stage.userData.usdMetersPerUnit = 0.01
	stage.userData.viewerScale = 0.01
	const { comparison } = await compare(openModel, stage, { filename: 'box.usdz' })
	fits(new THREE.Matrix4())

	await comparison.align(openModel, { openMmPerUnit: 1 })

	const [source] = alignModels.mock.calls[0]
	expect(extent(source).x).toBeCloseTo(100, 3)
})

test('taking the alignment away lays the version in its file\'s coordinates again', async () => {
	const openModel = model([10, 0, 0])
	const { comparison } = await compare(openModel, model([10, 0, 0]))
	fits(new THREE.Matrix4().makeTranslation(2, 0, 0))
	await comparison.align(openModel, { openMmPerUnit: 1 })
	expect(comparison.placingOf(openModel).elements[12]).toBeCloseTo(2, 6)

	comparison.clearAlignment()

	expect(comparison.aligned.value).toBe(false)
	expect(comparison.alignMedianMm.value).toBeNull()
	expect(comparison.placingOf(openModel).equals(new THREE.Matrix4())).toBe(true)
})

test('a fit that is refused changes nothing', async () => {
	const openModel = model([10, 0, 0])
	const { comparison } = await compare(openModel, model([10, 0, 0]))
	fits(new THREE.Matrix4().makeTranslation(9, 9, 9), { refused: true, inliers: 0.2 })

	const result = await comparison.align(openModel, { openMmPerUnit: 1 })

	expect(result.refused).toBe(true)
	expect(comparison.aligned.value).toBe(false)
	expect(comparison.placingOf(openModel).equals(new THREE.Matrix4())).toBe(true)
})

test('an alignment is forgotten when the comparison ends', async () => {
	const openModel = model([10, 0, 0])
	const { comparison, scene } = await compare(openModel, model([10, 0, 0]))
	fits(new THREE.Matrix4().makeTranslation(2, 0, 0))
	await comparison.align(openModel, { openMmPerUnit: 1 })

	comparison.clearComparison(scene)

	expect(comparison.aligned.value).toBe(false)
	expect(comparison.alignMedianMm.value).toBeNull()
})

test('a fit for a model since replaced is not applied', async () => {
	const openModel = model([10, 0, 0])
	const { comparison, scene } = await compare(openModel, model([10, 0, 0]))
	let finish = null
	alignModels.mockImplementation(() => new Promise((resolve) => { finish = resolve }))

	const aligning = comparison.align(openModel, { openMmPerUnit: 1 })
	await Promise.resolve()
	await new Promise((resolve) => setTimeout(resolve, 0))
	comparison.clearComparison(scene)
	finish({ matrix: new THREE.Matrix4().makeTranslation(2, 0, 0).toArray(), median: 0.1, inliers: 1, refused: false })

	await expect(aligning).rejects.toMatchObject({ name: 'AbortError' })
	expect(comparison.aligned.value).toBe(false)
})

test('a fit that is stopped rejects, and changes nothing', async () => {
	const openModel = model([10, 0, 0])
	const { comparison } = await compare(openModel, model([10, 0, 0]))
	alignModels.mockRejectedValue(new DOMException('stopped', 'AbortError'))
	const controller = new AbortController()

	await expect(comparison.align(openModel, { openMmPerUnit: 1, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
	expect(comparison.aligned.value).toBe(false)
})

test('the surfaces\' normals go with the points, so the gap is measured to a surface', async () => {
	const openModel = model([0, 0, 0])
	const { comparison } = await compare(openModel, model([0, 0, 0]))
	fits(new THREE.Matrix4())

	await comparison.align(openModel, { openMmPerUnit: 1 })

	const [source, target, options] = alignModels.mock.calls[0]
	expect(options.sourceNormals).toHaveLength(source.length)
	expect(options.targetNormals).toHaveLength(target.length)
	expect(Math.hypot(...options.targetNormals.slice(0, 3))).toBeCloseTo(1, 5)
})

test('changing the open file\'s unit forgets the alignment, which carried the old one', async () => {
	const openModel = model([10, 0, 0])
	const { comparison } = await compare(openModel, model([10, 0, 0]))
	fits(new THREE.Matrix4().makeTranslation(2, 0, 0))
	await comparison.align(openModel, { openMmPerUnit: 1 })

	comparison.setFileUnit('in')

	expect(comparison.aligned.value).toBe(false)
	expect(comparison.placingOf(openModel).equals(new THREE.Matrix4())).toBe(true)
})

test('an exploded model is fitted with its parts together', async () => {
	const openModel = model([0, 0, 0])
	const part = openModel.children[0]
	rememberOwnTransform(part, MOVED_BY.exploded)
	part.position.x += 100
	openModel.updateMatrixWorld(true)
	const { comparison } = await compare(openModel, model([0, 0, 0]))
	fits(new THREE.Matrix4())

	await comparison.align(openModel, { openMmPerUnit: 1 })

	const [, target] = alignModels.mock.calls[0]
	const box = new THREE.Box3()
	for (let i = 0; i < target.length; i += 3) {
		box.expandByPoint(new THREE.Vector3(target[i], target[i + 1], target[i + 2]))
	}
	// The cube spans 0 to 1 in its root's space; spread, its part would reach past 100
	expect(box.min.x).toBeGreaterThan(-0.5)
	expect(box.max.x).toBeLessThan(1.5)
	// And the parts are left where the view spread them
	expect(part.position.x).toBeGreaterThan(99)
})

describe('saving a fit', () => {
	test('the last fit is kept in millimetres, as the worker gave it, until the alignment goes', async () => {
		const openModel = model([10, 0, 0])
		const { comparison } = await compare(openModel, model([10, 0, 0]))
		const fit = new THREE.Matrix4().makeTranslation(2, 0, 0)
		fits(fit, { median: 0.25 })

		await comparison.align(openModel, { openMmPerUnit: 1 })

		// With the millimetres in one unit of the open root, for a version laid again in another
		expect(comparison.alignmentFit.value).toEqual({ matrix: fit.toArray(), medianMm: 0.25, openScale: 1 })
		comparison.clearAlignment()
		expect(comparison.alignmentFit.value).toBeNull()
	})

	test('a saved fit lays the compared model where Align would, whatever each file\'s unit', async () => {
		const fit = new THREE.Matrix4().makeRotationZ(0.3).setPosition(5, -2, 1)
		const aligned = await compare(model([10, 0, 0]), model([10, 0, 0]), { fileUnit: 'in' })
		fits(fit)
		await aligned.comparison.align(aligned.scene.children[0], { openMmPerUnit: 1 })
		const expected = aligned.comparison.placingOf(aligned.scene.children[0])

		const openModel = model([10, 0, 0])
		const { comparison } = await compare(openModel, model([10, 0, 0]), { fileUnit: 'in' })
		comparison.applyAlignment(openModel, { matrix: fit.toArray(), medianMm: 0.4, openMmPerUnit: 1 })

		comparison.placingOf(openModel).elements.forEach((value, i) => expect(value).toBeCloseTo(expected.elements[i], 6))
		expect(comparison.aligned.value).toBe(true)
		expect(comparison.alignMedianMm.value).toBe(0.4)
		expect(comparison.alignmentFit.value).toEqual({ matrix: fit.toArray(), medianMm: 0.4, openScale: 1 })
	})

	test('a version\'s fit saved before the file\'s unit changed lays it where it was, its median in the new unit', async () => {
		// Saved with the file in millimetres
		const fit = new THREE.Matrix4().makeRotationZ(0.3).setPosition(5, -2, 1)
		const before = await compare(model([10, 0, 0]), model([10, 0, 0]))
		fits(fit, { median: 0.4 })
		await before.comparison.align(before.scene.children[0], { openMmPerUnit: 1 })
		const expected = before.comparison.placingOf(before.scene.children[0])
		const saved = before.comparison.alignmentFit.value

		// The file is in inches after all: both the model and its version are 25.4 times larger
		const openModel = model([10, 0, 0])
		const { comparison } = await compare(openModel, model([10, 0, 0]), { fileUnit: 'in' })
		comparison.applyAlignment(openModel, { ...saved, sameUnit: true, openMmPerUnit: 25.4 })

		comparison.placingOf(openModel).elements.forEach((value, i) => expect(value).toBeCloseTo(expected.elements[i], 6))
		expect(comparison.alignMedianMm.value).toBeCloseTo(0.4 * 25.4, 9)
		expect(comparison.alignmentFit.value.openScale).toBeCloseTo(25.4, 9)
	})

	test('a version has no file id of its own; a file picked from the files does, until it goes', async () => {
		const openModel = model([0, 0, 0])
		const { scene, comparison } = await compare(openModel, model([0, 0, 0]))
		expect(comparison.comparisonFileId.value).toBeNull()
		expect(comparison.comparisonVersion.value.id).toBe('1')

		getFileIdByPath.mockResolvedValue({ id: 42 })
		global.fetch = jest.fn(() => Promise.resolve({ ok: true, headers: { get: () => null }, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }))
		loadModelByExtension.mockResolvedValue({ object3D: model([0, 0, 0]), animations: [] })
		await comparison.loadComparisonModelFromPath('/parts/bracket.stl', { THREE, scene })
		expect(comparison.comparisonSource.value).toBe('file')
		expect(comparison.comparisonFileId.value).toBe(42)

		comparison.clearComparison(scene)
		expect(comparison.comparisonFileId.value).toBeNull()
	})
})
