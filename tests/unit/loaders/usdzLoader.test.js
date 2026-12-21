/**
 * A USDZ opens as phones and AR tools save it: with its textures, upright and at its real
 * size, its prims named as in the file and its animation ready to play.
 *
 * box-cm.usdz is written by OpenUSD itself (scripts/make-usdz-fixture.py): a binary
 * (USDC) stage in centimetres, Z-up, with a textured 10 × 10 × 4 cm Base and a red
 * 10 × 10 × 1 cm Lid on it that rises 2 cm over one second. The stages for the edge cases
 * are text (USDA), zipped here with fflate, which three ships.
 */

import fs from 'fs'
import path from 'path'
import * as THREE from 'three'
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { NO_TEXTURE_URL } from '../../../src/loaders/BaseLoader.js'
import { USDCParser } from 'three/examples/jsm/loaders/usd/USDCParser.js'
import UsdzLoader from '../../../src/loaders/types/usdz.js'
import { isSupportedExtension, loadModelByExtension } from '../../../src/loaders/registry.js'
import { MODEL_EXTENSIONS, SUPPORTED_FORMATS } from '../../../src/config/viewer-config.js'
import { logger } from '../../../src/utils/logger.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/**
 * @param {Uint8Array} bytes - Bytes from any realm
 * @return {ArrayBuffer} A copy in this realm's ArrayBuffer, as the viewer hands a loader
 */
function own(bytes) {
	const copy = new Uint8Array(bytes.length)
	copy.set(bytes)
	return copy.buffer
}

/** @return {ArrayBuffer} tests/fixtures/box-cm.usdz */
const box = () => own(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'box-cm.usdz')))

/**
 * A USDZ of one text layer.
 *
 * @param {string} usda - The layer
 * @param {string} [name] - Its name in the package, which may put it in a folder
 * @return {ArrayBuffer} The package
 */
function usdz(usda, name = 'model.usda') {
	const zip = zipSync({ [name]: new Uint8Array(Buffer.from(usda, 'utf8')) })
	return own(zip)
}

/**
 * A stage of one triangle, 100 units along x and 50 along y (or z).
 *
 * @param {string} metadata - The stage's metadata lines
 * @param {string} [material] - A material for the triangle, bound as </Mat>
 * @return {string} The layer
 */
function triangle(metadata, material = '') {
	return `#usda 1.0
(
${metadata}
)
def Mesh "Triangle" (
    prepend apiSchemas = ["MaterialBindingAPI"]
)
{
    point3f[] points = [(0, 0, 0), (100, 0, 0), (0, 50, 0)]
    int[] faceVertexCounts = [3]
    int[] faceVertexIndices = [0, 1, 2]
    texCoord2f[] primvars:st = [(0, 0), (1, 0), (0, 1)] (interpolation = "vertex")
    ${material ? 'rel material:binding = </Mat>' : ''}
}
${material}
`
}

/**
 * @param {string} file - What the texture's `inputs:file` names
 * @return {string} A material whose colour is that texture
 */
const texturedWith = (file) => `def Material "Mat"
{
    token outputs:surface.connect = </Mat/Surface.outputs:surface>
    def Shader "Surface"
    {
        uniform token info:id = "UsdPreviewSurface"
        color3f inputs:diffuseColor.connect = </Mat/Image.outputs:rgb>
        token outputs:surface
    }
    def Shader "Image"
    {
        uniform token info:id = "UsdUVTexture"
        asset inputs:file = @${file}@
        float3 outputs:rgb
    }
}`

let imageLoads

beforeEach(() => {
	// What three loads: the URL after the loader's manager has had its say. The image is
	// decoded a moment later, as a browser decodes one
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

/**
 * @param {ArrayBuffer} buffer - The file
 * @return {Promise<object>} What the loader hands the viewer
 */
const load = (buffer) => new UsdzLoader().loadModel(buffer, { fileExtension: 'usdz' })

/**
 * @param {THREE.Object3D} object - A loaded model
 * @return {THREE.Vector3} Its size in the scene, which is in metres
 */
function sizeOf(object) {
	object.updateMatrixWorld(true)
	return new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3())
}

/**
 * @param {THREE.Object3D} object - A loaded model
 * @param {string} name - A mesh's name
 * @return {THREE.Mesh} That mesh
 */
function mesh(object, name) {
	let found = null
	object.traverse((child) => {
		if (child.isMesh && child.name === name) {
			found = child
		}
	})
	return found
}

describe('a binary package, as a phone or Blender writes it', () => {
	it('opens in metres, upright, with its prims named as in the file', async () => {
		const { object3D } = await load(box())

		const size = sizeOf(object3D)
		// 10 × 10 cm across, and 5 cm tall once Z-up is turned to Y-up
		expect(size.x).toBeCloseTo(0.1, 6)
		expect(size.y).toBeCloseTo(0.05, 6)
		expect(size.z).toBeCloseTo(0.1, 6)
		const names = []
		object3D.traverse((child) => child.isMesh && names.push(child.name))
		expect(names).toEqual(['Base', 'Lid'])
	})

	it('puts the lid where its whole-number translate says, which USD packs into the value itself', async () => {
		const { object3D } = await load(box())
		object3D.updateMatrixWorld(true)

		const base = new THREE.Box3().setFromObject(mesh(object3D, 'Base'))
		const lid = new THREE.Box3().setFromObject(mesh(object3D, 'Lid'))
		expect(lid.min.y - base.min.y).toBeCloseTo(0.04, 6)
	})

	it('hands the model over with its texture decoded, from the package itself', async () => {
		const { object3D } = await load(box())

		const map = mesh(object3D, 'Base').material.map
		expect(map).toBeTruthy()
		expect(map.image?.src).toMatch(/^blob:/)
		expect(mesh(object3D, 'Lid').material.map).toBeFalsy()
		expect(global.fetch).not.toHaveBeenCalled()
	})

	it('hands over its animation, as glTF and Collada models hand over theirs', async () => {
		const { animations } = await load(box())

		expect(animations).toHaveLength(1)
		expect(animations[0].tracks.map((track) => track.name)).toEqual(['Lid.position'])
	})
})

it('waits for the textures of a layer the stage references, as for its own', async () => {
	const root = `#usda 1.0
(
    metersPerUnit = 1
)
def Xform "Part" (
    prepend references = @./part.usda@
)
{
}
`
	const part = triangle('metersPerUnit = 1\ndefaultPrim = "Triangle"', texturedWith('checker.png'))
	const png = new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'checker.png')))
	const zip = zipSync({
		'root.usda': new Uint8Array(Buffer.from(root, 'utf8')),
		'part.usda': new Uint8Array(Buffer.from(part, 'utf8')),
		'checker.png': png,
	})

	const { object3D } = await load(own(zip))

	// three names a referenced layer's one mesh after the prim that references it
	const map = mesh(object3D, 'Part')?.material.map
	expect(map).toBeTruthy()
	expect(map.image?.src).toMatch(/^blob:/)
})

describe('the stage\'s unit', () => {
	it.each([
		['centimetres, when the stage does not say, as USD has it', 'upAxis = "Y"', 1],
		['metres', 'metersPerUnit = 1\nupAxis = "Y"', 100],
		['millimetres', 'metersPerUnit = 0.001\nupAxis = "Y"', 0.1],
		['centimetres, when the stage says no length at all', 'metersPerUnit = 0\nupAxis = "Y"', 1],
		['centimetres, when the stage says a length below nothing', 'metersPerUnit = -1\nupAxis = "Y"', 1],
	])('is %s', async (_unit, metadata, metres) => {
		const { object3D } = await load(usdz(triangle(metadata)))

		expect(sizeOf(object3D).x).toBeCloseTo(metres, 9)
		// What the unit code reads: the file's unit, and the scale that made the scene metres
		expect(object3D.userData.usdMetersPerUnit).toBeCloseTo(metres / 100, 12)
		expect(object3D.userData.viewerScale).toBeCloseTo(metres / 100, 12)
	})
})

it('turns a Z-up stage upright', async () => {
	const zUp = triangle('metersPerUnit = 1\nupAxis = "Z"').replace('(0, 50, 0)', '(0, 0, 50)')

	const size = sizeOf((await load(usdz(zUp))).object3D)

	expect(size.y).toBeCloseTo(50, 9)
	expect(size.z).toBeCloseTo(0, 9)
})

describe('a texture the package does not hold', () => {
	it.each([
		['a remote URL', 'model.usda', 'https://example.invalid/x.png'],
		['a protocol-relative URL', 'model.usda', '//evil-host/x.png'],
		['a relative path', 'model.usda', 'textures/x.png'],
		['a path above a layer in a folder', 'scene/model.usda', '../../secret/x.png'],
	])('is not requested: %s', async (_what, layer, file) => {
		const { object3D } = await load(usdz(triangle('metersPerUnit = 1', texturedWith(file)), layer))

		expect(imageLoads.length).toBeGreaterThan(0)
		expect(imageLoads.every((url) => url === NO_TEXTURE_URL)).toBe(true)
		expect(global.fetch).not.toHaveBeenCalled()
		expect(mesh(object3D, 'Triangle')).toBeTruthy()
	})
})

/**
 * A layer of one Xform with a triangle in it, and prims that reference other layers.
 *
 * @param {string} name - The Xform's name, and the layer's default prim
 * @param {Array<[string, string]>} refs - Each referencing prim's name and the reference
 * @return {string} The layer
 */
const layer = (name, refs) => `#usda 1.0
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
${refs.map(([prim, ref]) => `    def Xform "${prim}" (
        prepend references = ${ref}
    )
    {
    }`).join('\n')}
}
`

/**
 * @param {Object<string, string>} layers - Each layer by its name in the package, the root first
 * @return {ArrayBuffer} The package
 */
const packageOf = (layers) => own(zipSync(Object.fromEntries(
	Object.entries(layers).map(([name, text]) => [name, new Uint8Array(Buffer.from(text, 'utf8'))]),
)))

/**
 * @param {THREE.Object3D} object - A loaded model
 * @return {number} How many meshes it draws
 */
function meshCount(object) {
	let count = 0
	object.traverse((child) => {
		count += child.isMesh ? 1 : 0
	})
	return count
}

/*
 * OpenUSD drops a reference that leads back to a layer it is already composing, and opens
 * the rest. three composed it again, and again, until the stack ran out, and the file failed
 * to open with "Maximum call stack size exceeded".
 */
describe('a stage whose references loop', () => {
	it('opens when two layers reference each other, each drawn once', async () => {
		const { object3D } = await load(packageOf({
			'a.usda': layer('A', [['ToB', '@./b.usda@']]),
			'b.usda': layer('B', [['BackToA', '@./a.usda@']]),
		}))

		expect(meshCount(object3D)).toBe(2)
		expect(logger.warn).toHaveBeenCalledWith('USDLoader', expect.stringContaining('left out'), { reference: '@./a.usda@' })
	})

	it('opens when a layer references itself', async () => {
		const { object3D } = await load(packageOf({
			'a.usda': layer('A', [['Again', '@./a.usda@']]),
		}))

		expect(meshCount(object3D)).toBe(1)
	})

	it('opens when the loop runs through three layers', async () => {
		const { object3D } = await load(packageOf({
			'a.usda': layer('A', [['ToB', '@./b.usda@']]),
			'b.usda': layer('B', [['ToC', '@parts/../c.usda@']]),
			'c.usda': layer('C', [['BackToA', '@a.usda@']]),
		}))

		expect(meshCount(object3D)).toBe(3)
	})

	it('still draws a layer referenced twice side by side, which is no loop', async () => {
		const { object3D } = await load(packageOf({
			'a.usda': layer('A', [['Left', '@./b.usda@'], ['Right', '@./b.usda@']]),
			'b.usda': layer('B', []),
		}))

		expect(meshCount(object3D)).toBe(3)
	})

	it('still draws a prim of the layer itself, referenced by its path', async () => {
		const root = `#usda 1.0
(
    metersPerUnit = 1
)
def Xform "Proto"
{
    def Mesh "Triangle"
    {
        point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0, 1, 2]
    }
}
def Xform "Copy" (
    prepend references = @./a.usda@</Proto>
)
{
}
`
		const { object3D } = await load(packageOf({ 'a.usda': root }))

		expect(meshCount(object3D)).toBe(2)
	})

	it('leaves nothing behind: the same stage opens the same way twice', async () => {
		const looping = () => packageOf({ 'a.usda': layer('A', [['Again', '@./a.usda@']]) })

		expect(meshCount((await load(looping())).object3D)).toBe(1)
		expect(meshCount((await load(looping())).object3D)).toBe(1)
	})

	it('warns once for a stage, however many references it leaves out', async () => {
		logger.warn.mockClear()

		await load(packageOf({
			'a.usda': layer('A', [['One', '@./a.usda@'], ['Two', '@./a.usda@'], ['Three', '@./a.usda@']]),
		}))

		expect(logger.warn.mock.calls.filter(([, message]) => message.includes('left out'))).toHaveLength(1)
	})

	/*
	 * three composes a whole layer for a reference to one of its prims, so a layer whose prims
	 * reference each other through the layer's own path was composed again for every prim
	 * still unvisited, at every level: a million times over for ten prims.
	 */
	it('opens quickly when a layer\'s prims reference one another through its own path', async () => {
		const prims = Array.from({ length: 12 }, (_, i) => `def Xform "P${i}" (
    prepend references = @./s.usda@</P${(i + 1) % 12}>
)
{
    def Mesh "T${i}"
    {
        point3f[] points = [(0, 0, 0), (1, 0, 0), (0, 1, 0)]
        int[] faceVertexCounts = [3]
        int[] faceVertexIndices = [0, 1, 2]
    }
}`).join('\n')
		const started = Date.now()

		const { object3D } = await load(packageOf({ 's.usda': `#usda 1.0\n(\n    metersPerUnit = 1\n)\n${prims}\n` }))

		expect(meshCount(object3D)).toBeGreaterThanOrEqual(12)
		expect(Date.now() - started).toBeLessThan(3000)
	})

	/*
	 * No loop, but each layer references the next twice: 2^16 compositions. Past
	 * MAX_USD_COMPOSITIONS a stage's further references are left out, and it opens.
	 */
	it('stops composing a stage that references its layers too many times over', async () => {
		const layers = {}
		for (let i = 0; i < 16; i++) {
			layers[`l${i}.usda`] = layer(`L${i}`, i === 15 ? [] : [['Left', `@./l${i + 1}.usda@`], ['Right', `@./l${i + 1}.usda@`]])
		}
		const started = Date.now()

		const { object3D } = await load(packageOf(layers))

		expect(meshCount(object3D)).toBeGreaterThan(0)
		expect(Date.now() - started).toBeLessThan(5000)
		expect(logger.warn).toHaveBeenCalledWith('USDLoader', expect.stringContaining('too many'), expect.any(Object))
	}, 30000)
})

it('a package with nothing to draw fails as such', async () => {
	const empty = '#usda 1.0\n(\n    metersPerUnit = 1\n)\ndef Xform "Nothing"\n{\n}\n'

	await expect(load(usdz(empty))).rejects.toMatchObject({ type: 'empty', message: 'No geometry was found in this USDZ file.' })
})

it('is a format the viewer opens, under IANA\'s type', async () => {
	expect(MODEL_EXTENSIONS).toContain('usdz')
	expect(SUPPORTED_FORMATS.usdz.mimeType).toBe('model/vnd.usdz+zip')
	expect(isSupportedExtension('USDZ')).toBe(true)

	const { object3D } = await loadModelByExtension('usdz', box(), { fileExtension: 'usdz' })

	expect(mesh(object3D, 'Lid')).toBeTruthy()
})

/*
 * OpenUSD writes a vector of whole numbers from -128 to 127 into the value itself, a signed
 * byte each. three r187 read that for float and int vectors only, and the app read the
 * other five kinds itself; the fixture's translate is a double3. three reads them all
 * from r188 on.
 */
it.each([
	['double2', 19, [1, -2]],
	['double3', 23, [1, -2, 3]],
	['half3', 25, [1, -2, 3]],
	['double4', 27, [1, -2, 3, -4]],
	['half4', 29, [1, -2, 3, -4]],
])('reads a whole-number %s packed into its value', (_kind, typeEnum, components) => {
	new UsdzLoader()
	const bytes = new DataView(new ArrayBuffer(4))
	components.forEach((value, i) => bytes.setInt8(i, value))
	const valueRep = { typeEnum, getInlinedValue: () => bytes.getUint32(0, true) }

	// parseData() sets up the scratch view the parser converts through
	const parser = Object.assign(new USDCParser(), { _conversionView: new DataView(new ArrayBuffer(4)) })

	expect(parser._readInlinedValue(valueRep)).toEqual(components)
})
