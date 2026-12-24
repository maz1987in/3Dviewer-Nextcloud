/**
 * @jest-environment node
 *
 * An export is a file of the model, not of the view: Compare stands the open model to the
 * left of the middle, on the grid, and may have it hidden. Exported meanwhile, it is written
 * where it was before, and all of it; a move made with the gizmo is kept, as always. (The
 * node environment, because fflate cannot read a jsdom Uint8Array.)
 */
import * as THREE from 'three'
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { useComparison } from '../../../src/composables/useComparison.js'
import { useExport } from '../../../src/composables/useExport.js'
import { build3MF } from '../../../src/utils/threeMFWriter.js'
import { buildUsdz } from '../../../src/utils/usdz.js'
import { parseInMillimetres } from '../../../src/utils/slicerExport.js'
import { useTransformGizmo } from '../../../src/composables/useTransformGizmo.js'
import { MOVED_BY, withOwnTransforms } from '../../../src/utils/viewerTransforms.js'

jest.mock('@nextcloud/dialogs', () => ({ getFilePickerBuilder: jest.fn() }), { virtual: true })
jest.mock('../../../src/loaders/registry.js', () => ({ loadModelByExtension: jest.fn() }))
jest.mock('../../../src/utils/fileVersions.js', () => ({ fetchVersion: jest.fn() }))
jest.mock('../../../src/loaders/multiFileHelpers.js', () => ({ getFileIdByPath: jest.fn(), loadModelWithDependencies: jest.fn() }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

jest.mock('three/examples/jsm/controls/TransformControls.js', () => {
	const { Object3D } = jest.requireActual('three')
	return {
		TransformControls: class {
			setMode() {}
			setSize() {}
			getHelper() { return new Object3D() }
			addEventListener() {}
			attach() {}
			detach() {}
			dispose() {}
		},
	}
})

// GLTFExporter reads its Blob back with a FileReader, which Node does not have
beforeAll(() => {
	global.FileReader = class {
		readAsArrayBuffer(blob) {
			blob.arrayBuffer().then((buffer) => {
				this.result = buffer
				this.onloadend?.()
			})
		}
	}
})
afterAll(() => {
	delete global.FileReader
})

function box() {
	const root = new THREE.Group()
	root.name = 'bracket'
	const geometry = new THREE.BoxGeometry(80, 20, 40)
	root.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ name: 'steel' })))
	root.position.set(5, 10, -3)
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	return root
}

/**
 * The model beside another, as Compare lays the two out.
 * @param {THREE.Object3D} open - The open model
 */
function laidOut(open) {
	const comparison = useComparison()
	comparison.fitBothModelsToView(open, box(), jest.fn(), open.parent, 1)
	return comparison
}

async function written(method, root, options = {}) {
	let bytes = null
	await useExport()[method](root, 'bracket', { paced: false, ...options, onFile: async (blob) => { bytes = new Uint8Array(await blob.arrayBuffer()) } })
	return bytes
}

/**
 * What a file says of where the model is, without the parts that differ from file to file.
 * @param {string} method - The export
 * @param {Uint8Array} bytes - The file
 */
function said(method, bytes) {
	if (method === 'exportAs3MF') {
		return strFromU8(unzipSync(bytes)['3D/3dmodel.model'])
	}
	if (method === 'exportAsUSDZ') {
		return Object.entries(unzipSync(bytes)).map(([name, file]) => strFromU8(file).match(/matrix4d[^\n]*/g) ?? name.replace(/\d+/g, '')).join('\n')
	}
	if (method === 'exportAsGLB') {
		const view = new DataView(bytes.buffer, bytes.byteOffset)
		return strFromU8(bytes.subarray(20, 20 + view.getUint32(12, true)))
	}
	return Buffer.from(bytes).toString(method === 'exportAsOBJ' ? 'latin1' : 'hex')
}

const METHODS = ['exportAsGLB', 'exportAsSTL', 'exportAsOBJ', 'exportAsPLY', 'exportAs3MF', 'exportAsUSDZ']

describe.each(METHODS)('%s while Compare has the model beside another', (method) => {
	it('writes the model in its own place', async () => {
		const alone = said(method, await written(method, box()))
		const open = box()
		laidOut(open)
		const beside = open.position.clone()
		expect(beside.x).not.toBeCloseTo(5, 1)

		expect(said(method, await written(method, open))).toBe(alone)
		// And leaves it on screen beside the other
		expect(open.position.toArray()).toEqual(beside.toArray())
		expect(open.matrixWorld.elements[12]).toBeCloseTo(beside.x, 6)
	})

	it('writes it when the comparison bar has it hidden', async () => {
		const alone = said(method, await written(method, box()))
		const open = box()
		laidOut(open).toggleOriginalModel(open)

		expect(said(method, await written(method, open))).toBe(alone)
		expect(open.visible).toBe(false)
	})
})

// The formats written as text, whose numbers can be read back
test.each(['exportAsGLB', 'exportAsOBJ', 'exportAs3MF', 'exportAsUSDZ'])('%s keeps a move made while comparing', async (method) => {
	const moved = box()
	moved.position.x += 7
	moved.updateMatrixWorld(true)
	const expected = said(method, await written(method, moved))
	const open = box()
	laidOut(open)
	open.position.x += 7
	open.updateMatrixWorld(true)

	// To the rounding of there and back
	const numbers = (text) => (text.match(/-?\d+\.\d+(e-?\d+)?|-?\d+/g) ?? []).map(Number)
	expect(numbers(said(method, await written(method, open)))).toEqual(numbers(expected).map((value) => expect.closeTo(value, 4)))
})

describe('what does not go through Export', () => {
	it('Send to Slicer writes its copies in the model\'s own place', async () => {
		const where = (root) => parseInMillimetres(root, 1, (model) => {
			const at = []
			model.traverse((node) => at.push(node.matrixWorld.toArray()))
			return at
		})
		const open = box()
		laidOut(open)
		expect(where(open)).toEqual(where(box()))
		expect(await build3MF(open)).toEqual(await build3MF(box()))
	})

	it('Quick Look gets the model in its own place', async () => {
		const open = box()
		laidOut(open)
		expect(said('exportAsUSDZ', await buildUsdz(open))).toBe(said('exportAsUSDZ', await buildUsdz(box())))
	})
})

test('a GLB is copied without its notes of the model going through JSON', async () => {
	const open = box()
	open.userData = { tenth: 0.1, when: new Date(0), size: 12n }
	laidOut(open)
	const warned = jest.spyOn(console, 'warn').mockImplementation(() => {})

	await expect(written('exportAsGLB', open)).resolves.not.toBeNull()
	warned.mockRestore()
})

test('once Compare is left, an export has nothing to put back', async () => {
	const open = box()
	const comparison = laidOut(open)
	comparison.clearComparison()
	open.position.set(1, 2, 3)
	open.updateMatrixWorld(true)
	const expected = box()
	expected.position.set(1, 2, 3)
	expected.updateMatrixWorld(true)

	expect(said('exportAsOBJ', await written('exportAsOBJ', open))).toBe(said('exportAsOBJ', await written('exportAsOBJ', expected)))
})

describe('a model moved with the transform tool before Compare', () => {
	/** The model moved by 20 in x from where it was loaded, then compared, with its transform tool. */
	async function movedThenCompared() {
		const open = box()
		const gizmo = useTransformGizmo()
		await gizmo.init(new THREE.Scene(), new THREE.PerspectiveCamera(), {}, null)
		gizmo.toggle(open)
		moveBy(open, 20)
		return { open, gizmo, comparison: laidOut(open) }
	}
	function moveBy(open, x) {
		open.position.x += x
		open.updateMatrixWorld(true)
	}
	const placed = (x) => {
		const model = box()
		moveBy(model, x)
		return model
	}

	it.each(METHODS)('%s writes it where it was moved to, and where it was loaded after Reset', async (method) => {
		const { open, gizmo } = await movedThenCompared()
		expect(said(method, await written(method, open))).toBe(said(method, await written(method, placed(20))))

		gizmo.resetTransform()

		expect(said(method, await written(method, open))).toBe(said(method, await written(method, box())))
	})

	it('a move made after Reset starts from where it was loaded', async () => {
		const { open, gizmo, comparison } = await movedThenCompared()
		gizmo.resetTransform()
		moveBy(open, 7)

		expect(said('exportAsSTL', await written('exportAsSTL', open))).toBe(said('exportAsSTL', await written('exportAsSTL', placed(7))))
		comparison.clearComparison()
		expect(open.position.toArray()).toEqual([12, 10, -3])
	})

	it('laid out again after Reset, it is written where it was loaded, and goes back there', async () => {
		const { open, gizmo, comparison } = await movedThenCompared()
		gizmo.resetTransform()
		comparison.fitBothModelsToView(open, comparison.comparisonModel.value ?? box(), jest.fn(), open.parent, 1)
		expect(open.position.x).not.toBeCloseTo(5, 1)

		expect(said('exportAsSTL', await written('exportAsSTL', open))).toBe(said('exportAsSTL', await written('exportAsSTL', box())))
		comparison.clearComparison()
		expect(open.position.toArray()).toEqual([5, 10, -3])
	})

	it('Send to Slicer writes a copy standing as the original file does where it was loaded', async () => {
		const { open } = await movedThenCompared()
		const beside = open.position.toArray()
		const matrix = (root) => parseInMillimetres(root, 1, (model) => {
			let found = null
			model.traverse((node) => { found = node.isMesh ? node.matrixWorld.toArray() : found })
			return found
		})

		expect(withOwnTransforms(open, () => matrix(open), { movedBy: [MOVED_BY.gizmo] })).toEqual(matrix(box()))
		expect(open.position.toArray()).toEqual(beside)
	})
})
