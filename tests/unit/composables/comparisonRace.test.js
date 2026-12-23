/**
 * Leaving Compare while a model loads, and comparing with another before the first one has
 * finished: what the first does when it does finish must not touch the second.
 */
import * as THREE from 'three'
import { useComparison } from '../../../src/composables/useComparison.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'
import { getFileIdByPath, loadModelWithDependencies } from '../../../src/loaders/multiFileHelpers.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))

const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

let scene
let context
beforeEach(() => {
	jest.clearAllMocks()
	scene = new THREE.Scene()
	context = { THREE, scene, hasDraco: false, hasKtx2: false }
	getFileIdByPath.mockResolvedValue({ id: 7 })
	global.fetch = jest.fn(() => Promise.resolve({ ok: true, headers: { get: () => null }, arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }))
})

test('a multi-file model whose files arrive after Compare was left does not end the next comparison', async () => {
	let arrive
	loadModelWithDependencies.mockReturnValue(new Promise((resolve) => { arrive = resolve }))
	loadModelByExtension.mockImplementation(() => Promise.resolve({ object3D: mesh(), animations: [] }))
	const comparison = useComparison()
	comparison.toggleComparisonMode()
	const first = comparison.loadComparisonModelFromPath('/models/slow.obj', context)
	await settle()
	comparison.toggleComparisonMode()

	comparison.toggleComparisonMode()
	await comparison.loadComparisonModelFromPath('/models/small.stl', context)
	const shown = comparison.comparisonModel.value
	arrive({ mainFile: { arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }, dependencies: [], missingFiles: [] })

	await expect(first).rejects.toMatchObject({ name: 'AbortError' })
	expect(shown).not.toBeNull()
	expect(comparison.comparisonModel.value === shown).toBe(true)
	expect(comparison.comparisonFilename.value).toBe('small.stl')
	expect(comparison.isComparisonMode.value).toBe(true)
	expect(loadModelByExtension).toHaveBeenCalledTimes(1)
})

test('a loader that finishes after Compare was left takes only its own model away', async () => {
	let finish
	const late = mesh()
	loadModelByExtension.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
	loadModelByExtension.mockImplementation(() => Promise.resolve({ object3D: mesh(), animations: [] }))
	const comparison = useComparison()
	const first = comparison.loadComparisonModelFromPath('/models/slow.stl', context)
	await settle()
	comparison.clearComparison()
	await comparison.loadComparisonModelFromPath('/models/small.stl', context)
	const shown = comparison.comparisonModel.value
	scene.add(shown)

	// Some loaders add their model to the scene as they finish
	scene.add(late)
	finish({ object3D: late, animations: [] })

	await expect(first).rejects.toMatchObject({ name: 'AbortError' })
	expect(comparison.comparisonModel.value === shown).toBe(true)
	expect(scene.children).toEqual([shown])
	expect(comparison.comparisonFileId.value).toBe(7)
})

test('a load that was stopped does not say the next one has finished loading', async () => {
	let finish
	loadModelByExtension.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
	loadModelByExtension.mockImplementation(() => new Promise(() => {}))
	const comparison = useComparison()
	const first = comparison.loadComparisonModelFromPath('/models/slow.stl', context)
	await settle()
	comparison.clearComparison()
	comparison.loadComparisonModelFromPath('/models/next.stl', context)
	await settle()
	finish({ object3D: mesh(), animations: [] })
	await first.catch(() => {})

	expect(comparison.isComparisonLoading.value).toBe(true)
})

test('a file that may not be downloaded says so in words for a person', async () => {
	global.fetch = jest.fn(() => Promise.resolve({ ok: false, status: 403, headers: { get: () => null } }))
	const comparison = useComparison()
	await expect(comparison.loadComparisonModelFromPath('/models/part.stl', context)).rejects.toMatchObject({ type: 'permission' })
	expect(comparison.isComparisonLoading.value).toBe(false)
})
