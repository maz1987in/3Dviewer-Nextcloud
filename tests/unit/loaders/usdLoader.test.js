/**
 * A loose USD stage opens with the layers and textures it names, which the viewer fetched
 * beside it: packed with the stage into a USDZ in memory and opened as one.
 *
 * tests/fixtures/usd-assembly is written by OpenUSD itself (scripts/make-usd-fixture.py): a
 * text root in centimetres referencing a binary bolt, 2 × 10 × 2 cm and textured through
 * `../textures/checker.png`, and a text nut, 4 × 2 × 4 cm, moved 20 cm along x.
 */

import fs from 'fs'
import path from 'path'
import * as THREE from 'three'
import { NO_TEXTURE_URL } from '../../../src/loaders/BaseLoader.js'
import UsdLoader from '../../../src/loaders/types/usd.js'
import { gatherUsdCompanions } from '../../../src/loaders/usdCompanions.js'
import { isSupportedExtension, loadModelByExtension } from '../../../src/loaders/registry.js'
import { MODEL_EXTENSIONS, MULTI_FILE_FORMATS, SUPPORTED_FORMATS } from '../../../src/config/viewer-config.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const ASSEMBLY = path.join(__dirname, '..', '..', 'fixtures', 'usd-assembly')

/** @return {ArrayBuffer} A file of the fixture, in this realm's ArrayBuffer */
const read = (name) => {
	const bytes = fs.readFileSync(path.join(ASSEMBLY, name))
	const copy = new Uint8Array(bytes.length)
	copy.set(bytes)
	return copy.buffer
}

/** @return {Promise<File[]>} The root's companions, as the viewer hands them to the loader */
async function companions() {
	const { files } = await gatherUsdCompanions('assembly.usda', new Uint8Array(read('assembly.usda')), async (where) => (
		fs.existsSync(path.join(ASSEMBLY, where)) ? new File([read(where)], where.split('/').pop()) : null
	))
	return files.map(({ path: where, keys, file }) => Object.assign(file, { _relativePath: where, _usdKeys: keys }))
}

let imageLoads

beforeEach(() => {
	imageLoads = []
	jest.spyOn(THREE.ImageLoader.prototype, 'load').mockImplementation(function(url, onLoad) {
		const resolved = this.manager.resolveURL(url)
		imageLoads.push(resolved)
		const image = { width: 1, height: 1, src: resolved }
		setTimeout(() => onLoad?.(image), 0)
		return image
	})
	global.fetch = jest.fn(async (url) => {
		throw new Error(`no request may be made, not even for ${url}`)
	})
	let made = 0
	URL.createObjectURL = jest.fn(() => `blob:test/${++made}`)
	URL.revokeObjectURL = jest.fn()
})

afterEach(() => {
	jest.restoreAllMocks()
})

const mesh = (object, name) => {
	let found = null
	object.traverse((child) => {
		if (child.isMesh && child.name === name) {
			found ??= child
		}
	})
	return found
}

/** @return {{size: number[], min: number[]}} A mesh's size and lowest corner, in millimetres */
const measure = (object, name) => {
	object.updateMatrixWorld(true)
	const box = new THREE.Box3().setFromObject(mesh(object, name))
	const mm = (v) => [v.x, v.y, v.z].map((n) => Math.round(n * 1000))
	return { size: mm(box.getSize(new THREE.Vector3())), min: mm(box.min) }
}

describe('a stage with the files it names', () => {
	it('opens every layer it references, at its size in centimetres, the bolt with its texture', async () => {
		const { object3D } = await new UsdLoader().loadModel(read('assembly.usda'), {
			fileExtension: 'usda',
			filename: 'models/assembly.usda',
			additionalFiles: await companions(),
		})

		// three names a referenced layer's one mesh after the prim that references it
		const bolt = measure(object3D, 'Bolt')
		const nut = measure(object3D, 'Nut')
		expect(bolt.size).toEqual([20, 100, 20])
		expect(nut.size).toEqual([40, 20, 40])
		// Both on the floor, the nut 20 cm to the right, wherever the viewer centred them
		expect(nut.min.map((n, i) => n - bolt.min[i])).toEqual([190, 0, -10])
		const map = mesh(object3D, 'Bolt').material.map
		expect(map?.image?.src).toMatch(/^blob:/)
		expect(mesh(object3D, 'Nut').material.map).toBeFalsy()
		expect(object3D.userData.usdMetersPerUnit).toBe(0.01)
		expect(global.fetch).not.toHaveBeenCalled()
	})
})

describe('a package whose paths climb through `..`', () => {
	it('finds a layer and a texture under the folded path three is taught to look them up by', async () => {
		const root = new TextEncoder().encode(`#usda 1.0
(
    metersPerUnit = 0.01
)
def Xform "Assembly"
{
    def Xform "Bolt" (
        prepend references = @./parts/../parts/bolt.usdc@
    )
    {
    }
}
`)
		const bolt = Object.assign(new File([read('parts/bolt.usdc')], 'bolt.usdc'), { _usdKeys: ['parts/bolt.usdc'] })
		const checker = Object.assign(new File([read('textures/checker.png')], 'checker.png'), { _usdKeys: ['textures/checker.png'] })

		const { object3D } = await new UsdLoader().loadModel(root.buffer, { fileExtension: 'usda', filename: 'scene.usda', additionalFiles: [bolt, checker] })

		expect(measure(object3D, 'Bolt').size).toEqual([20, 100, 20])
		expect(mesh(object3D, 'Bolt').material.map?.image?.src).toMatch(/^blob:/)
	})
})

describe('a stage without the files it names', () => {
	it('opens a binary layer alone, untextured, without asking anywhere for its texture', async () => {
		const { object3D } = await new UsdLoader().loadModel(read('parts/bolt.usdc'), { fileExtension: 'usdc', filename: 'bolt.usdc' })

		expect(measure(object3D, 'Shaft').size).toEqual([20, 100, 20])
		expect(imageLoads.every((url) => url === NO_TEXTURE_URL)).toBe(true)
		expect(global.fetch).not.toHaveBeenCalled()
	})

	it('fails as having nothing to draw when all it draws is in the layers it names', async () => {
		await expect(new UsdLoader().loadModel(read('assembly.usda'), { fileExtension: 'usda', filename: 'assembly.usda' }))
			.rejects.toMatchObject({ type: 'empty', message: 'No geometry was found in this USD file.' })
	})

	it.each([
		['binary', 'parts/bolt.usdc', 'Shaft'],
		['text', 'parts/nut.usda', 'Body'],
	])('opens a .usd file that is %s', async (_kind, name, part) => {
		const { object3D } = await new UsdLoader().loadModel(read(name), { fileExtension: 'usd', filename: 'part.usd' })

		expect(mesh(object3D, part)).toBeTruthy()
	})

	it('opens with no name given, as a stage of its extension', async () => {
		const { object3D } = await new UsdLoader().loadModel(read('parts/nut.usda'), { fileExtension: 'usda' })

		expect(mesh(object3D, 'Body')).toBeTruthy()
	})
})

describe('the formats', () => {
	it.each([
		['usd', 'model/x-usd'],
		['usda', 'model/vnd.usda'],
		['usdc', 'model/x-usdc'],
	])('.%s opens with the files it names, under %s', async (extension, mimeType) => {
		expect(MODEL_EXTENSIONS).toContain(extension)
		expect(MULTI_FILE_FORMATS).toContain(extension)
		expect(SUPPORTED_FORMATS[extension].mimeType).toBe(mimeType)
		expect(isSupportedExtension(extension.toUpperCase())).toBe(true)
	})

	it('is loaded through the registry', async () => {
		const { object3D } = await loadModelByExtension('usdc', read('parts/bolt.usdc'), { fileExtension: 'usdc', filename: 'bolt.usdc' })

		expect(mesh(object3D, 'Shaft')).toBeTruthy()
	})
})

it('opens a loose stage whose layers reference each other, each drawn once', async () => {
	const layer = (name, other) => `#usda 1.0
(
    defaultPrim = "${name}"
    metersPerUnit = 1
)
def Xform "${name}"
{
    def Mesh "${name}Triangle"
    {
        point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0, 1, 2]
    }
    def Xform "To${other}" (
        prepend references = @./${other.toLowerCase()}.usda@
    )
    {
    }
}
`
	const bytes = (text) => new Uint8Array(Buffer.from(text, 'utf8'))
	const layers = { 'a.usda': bytes(layer('A', 'B')), 'b.usda': bytes(layer('B', 'A')) }
	const { files } = await gatherUsdCompanions('a.usda', layers['a.usda'], async (where) => (
		layers[where] ? new File([layers[where]], where) : null
	))
	const additionalFiles = files.map(({ path: where, keys, file }) => Object.assign(file, { _relativePath: where, _usdKeys: keys }))
	const root = layers['a.usda'].slice().buffer

	const { object3D } = await new UsdLoader().loadModel(root, { filename: 'a.usda', fileExtension: 'usda', additionalFiles })

	let meshes = 0
	object3D.traverse((child) => {
		meshes += child.isMesh ? 1 : 0
	})
	expect(meshes).toBe(2)
})
