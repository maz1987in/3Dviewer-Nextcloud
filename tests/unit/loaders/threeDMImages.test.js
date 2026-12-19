/**
 * The images stored in a Rhino file do not stay in memory once they have loaded.
 *
 * three.js's loader for rhino3dm 9 makes a blob: URL for each and never takes it back, and
 * a blob: URL keeps its bytes for as long as the page is open.
 */
import ThreeDMLoader from '../../../src/loaders/types/threeDM.js'
import { Rhino3dmLoader } from '../../../src/loaders/three/3DMLoader.js'

jest.mock('@nextcloud/router', () => ({
	generateFilePath: (app, type, file) => `/custom_apps/${app}/${type}/${file}`,
	imagePath: (app, p) => `/custom_apps/${app}/img/${p}`,
}))

const texture = (file) => ({ type: 'Diffuse', file, wrapU: 'Repeat', wrapV: 'Repeat', repeat: [1, 1], offset: [0, 0], rotation: 0 })

/** @return {object} What the worker sends for one triangle with a picture on it */
const decoded = () => ({
	objects: [{
		objectType: 'Mesh',
		geometry: { format: 'buffers', position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]) },
		attributes: { id: 'a', layerIndex: 0, materialSource: { name: 'ObjectMaterialSource_MaterialFromObject' }, materialIndex: 0 },
	}],
	materials: [{
		name: 'Wood',
		diffuseColor: { r: 1, g: 2, b: 3, a: 255 },
		emissionColor: { r: 0, g: 0, b: 0, a: 255 },
		specularColor: { r: 0, g: 0, b: 0, a: 255 },
		transparency: 0,
		reflectivity: 0,
		pbrSupported: false,
		textures: [texture('/wood.png')],
	}],
	layers: [{ name: 'Default', visible: true }],
	settings: {},
	renderSettings: {},
	renderEnvironment: null,
	files: new Map([
		['/wood.png', { bytes: new Uint8Array([1]), mimeType: 'image/png', extension: 'png' }],
		['/unused.png', { bytes: new Uint8Array([2]), mimeType: 'image/png', extension: 'png' }],
	]),
})

test('an image keeps its URL while it loads, and gives it back afterwards', async () => {
	jest.useFakeTimers()
	URL.createObjectURL = jest.fn(() => 'blob:wood')
	URL.revokeObjectURL = jest.fn()
	jest.spyOn(Rhino3dmLoader.prototype, 'parse').mockImplementation(function(buffer, onLoad) {
		onLoad(this._createGeometry(decoded()))
	})

	const loading = new ThreeDMLoader()
	loading.processModel = (object) => object
	const model = await loading.loadModel(new ArrayBuffer(8), {})

	expect(model.children).toHaveLength(1)
	expect(model.children[0].material.map).toBeTruthy()
	expect(URL.createObjectURL).toHaveBeenCalledTimes(1)
	expect(URL.revokeObjectURL).not.toHaveBeenCalled()

	jest.advanceTimersByTime(60000)
	expect(URL.revokeObjectURL.mock.calls).toEqual([['blob:wood']])
	jest.useRealTimers()
})
