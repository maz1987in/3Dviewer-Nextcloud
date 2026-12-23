/**
 * The 3DM loader settles, whatever its worker does (#204).
 *
 * Rhino3dmLoader hears from its worker only by message. When the rhino3dm runtime failed
 * to start — blocked by the CSP, or with no wasm to load — the worker never sent one,
 * parse() never called back, and the viewer spun with no error. The loader now gives the
 * decode a deadline, reports the worker's own error text when it does send one, and
 * terminates its worker on every outcome.
 */

import { Group, Mesh } from 'three'
import ThreeDMLoader from '../../../src/loaders/types/threeDM.js'

const mockParse = jest.fn()
const mockDispose = jest.fn()

jest.mock('../../../src/loaders/three/3DMLoader.js', () => ({
	Rhino3dmLoader: jest.fn().mockImplementation(() => ({
		setLibraryPath: jest.fn(),
		parse: mockParse,
		dispose: mockDispose,
	})),
}))

jest.mock('@nextcloud/router', () => ({
	generateFilePath: (app, type, file) => `/custom_apps/${app}/${type}/${file}`,
	// viewer-config pulls this in for its format icons; irrelevant here.
	imagePath: (app, p) => `/custom_apps/${app}/img/${p}`,
}))

beforeEach(() => {
	mockParse.mockReset()
	mockDispose.mockReset()
	jest.useRealTimers()
})

test('a worker that never answers becomes an error, and its worker is terminated', async () => {
	jest.useFakeTimers()
	mockParse.mockImplementation(() => {})

	const loading = new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})
	const settled = expect(loading).rejects.toThrow(/rhino3dm runtime did not respond/)
	jest.advanceTimersByTime(120000)
	await settled

	expect(mockDispose).toHaveBeenCalledTimes(1)
})

test('a worker error is reported by its message, not as [object Object]', async () => {
	mockParse.mockImplementation((buffer, onLoad, onError) => {
		onError({ type: 'error', id: 1, error: { message: 'Invalid 3DM archive', stack: '' } })
	})

	await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {}))
		.rejects.toMatchObject({ type: 'parsing', cause: expect.objectContaining({ message: '3DM decoding failed: Invalid 3DM archive' }) })
	expect(mockDispose).toHaveBeenCalledTimes(1)
})

test('a decoder that could not be fetched is reported as it was, not as a damaged file', async () => {
	const offline = new TypeError('Failed to fetch')
	mockParse.mockImplementation((buffer, onLoad, onError) => onError(offline))

	await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).rejects.toBe(offline)
})

test('a successful decode also terminates its worker', async () => {
	mockParse.mockImplementation((buffer, onLoad) => onLoad({ children: [] }))

	// An empty object is still rejected, but only after parse() has settled.
	await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {}))
		.rejects.toMatchObject({ type: 'empty', message: 'No geometry was found in this 3DM file.' })
	expect(mockDispose).toHaveBeenCalledTimes(1)
})

describe('objects saved without a display mesh', () => {
	const warning = (guid, type = 'missing mesh', where = {}) => ({ message: 'THREE.3DMLoader: it was not drawn', type, guid, visible: true, layerIndex: 0, ...where })

	/**
	 * @param {object[]} warnings - What the worker said of the objects it left out
	 * @param {object[]} [children] - What it drew
	 */
	const decodesTo = (warnings, children = []) => {
		const object = new Group()
		object.userData.warnings = warnings
		object.userData.layers = [{ visible: true }, { visible: false }]
		children.forEach((child) => object.add(child))
		mockParse.mockImplementation((buffer, onLoad) => onLoad(object))
	}

	test('a file with nothing else says how to save it so that it can be shown', async () => {
		decodesTo([warning('a')])

		await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).rejects.toMatchObject({
			type: 'empty',
			message: 'This 3DM file was saved without display meshes, so there is nothing to show. Open it in Rhino in a shaded view and save it without “Save small”.',
		})
	})

	test('a file with others opens, and counts each object once', async () => {
		decodesTo([warning('a'), warning('b'), warning('a'), warning('dimension', 'not implemented')], [new Mesh()])

		await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).resolves.toMatchObject({ leftOut: { withoutDisplayMesh: 2 } })
	})

	test('what its author hid, itself or by its layer, is not missed', async () => {
		const hidden = [warning('a', 'missing mesh', { visible: false }), warning('b', 'missing mesh', { layerIndex: 1 })]
		decodesTo(hidden, [new Mesh()])
		expect((await new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).leftOut).toBeUndefined()

		decodesTo([...hidden, warning('c')], [new Mesh()])
		await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).resolves.toMatchObject({ leftOut: { withoutDisplayMesh: 1 } })

		// With nothing else in the file, it is still why there is nothing to show
		decodesTo(hidden)
		await expect(new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).rejects.toThrow(/saved without display meshes/)
	})

	test('what the viewer does not draw at all is not a missing mesh', async () => {
		decodesTo([warning('dimension', 'not implemented')], [new Mesh()])

		expect((await new ThreeDMLoader().loadModel(new ArrayBuffer(8), {})).leftOut).toBeUndefined()
	})
})
