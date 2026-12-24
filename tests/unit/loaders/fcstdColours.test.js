/**
 * A FreeCAD document's parts have the colours FreeCAD shows them in.
 *
 * A `.brp` holds no colour: FreeCAD keeps it in GuiDocument.xml, and the colours of single
 * faces in a file beside it. Neither was read, so every document opened in one grey.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Box3, SRGBColorSpace, Vector3 } from 'three'
import FcstdLoader from '../../../src/loaders/types/fcstd.js'
import { buildGroupFromOccResult, getOcct } from '../../../src/loaders/occt-runtime.js'
import { documentXml, fcstd, guiDocumentXml, occtBox } from '../helpers/freecadDocument.js'

jest.mock('../../../src/loaders/occt-runtime.js', () => ({
	...jest.requireActual('../../../src/loaders/occt-runtime.js'),
	getOcct: jest.fn(),
}))

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const DIST = path.resolve(process.cwd(), 'node_modules/occt-import-js/dist')
const SAVED = path.join(DIST, '../test/testfiles/cube-fcstd')

/** A colour as FreeCAD packs it: red in the top byte, how see-through it is in the lowest */
const packed = (hex, alpha = 0) => hex * 256 + alpha

const shapeColour = (hex) => `<Property name="ShapeColor" type="App::PropertyColor"><PropertyColor value="${packed(hex)}"/></Property>`
const transparency = (percent) => `<Property name="Transparency" type="App::PropertyPercent"><Integer value="${percent}"/></Property>`
const diffuseColours = (file) => `<Property name="DiffuseColor" type="App::PropertyColorList"><ColorList file="${file}"/></Property>`
const appearance = (file) => `<Property name="ShapeAppearance" type="App::PropertyMaterialList"><MaterialList file="${file}" version="3"/></Property>`

/**
 * @param {number[]} colours - A colour a face, as hex
 * @return {Uint8Array} The list as FreeCAD 0.20 saves it
 */
function colourList(colours) {
	const bytes = Buffer.alloc(4 + 4 * colours.length)
	bytes.writeUInt32LE(colours.length, 0)
	colours.forEach((hex, i) => bytes.writeUInt32LE(packed(hex), 4 + 4 * i))
	return bytes
}

/**
 * @param {number[]} colours - A material a face, by its diffuse colour
 * @param {number} [seeThrough] - How see-through each is, 0..1
 * @return {Uint8Array} The list as FreeCAD 1.0 saves it: its colours, then three empty
 *   strings for each
 */
function materialList(colours, seeThrough = 0) {
	const bytes = Buffer.alloc(4 + (24 + 12) * colours.length)
	bytes.writeUInt32LE(colours.length, 0)
	colours.forEach((hex, i) => {
		const at = 4 + 24 * i
		;[0x555555, hex, 0x888888, 0].forEach((colour, j) => bytes.writeUInt32LE(packed(colour, 255), at + 4 * j))
		bytes.writeFloatLE(0.9, at + 16)
		bytes.writeFloatLE(seeThrough, at + 20)
	})
	return bytes
}

/**
 * @param {string} look - The box's view provider's properties, as XML
 * @param {Record<string, Uint8Array>} [files] - What they name
 * @return {Promise<object>} The box's mesh
 */
async function boxShown(look, files = {}) {
	const { object3D } = await new FcstdLoader().loadModel(fcstd({
		'Document.xml': documentXml([{ name: 'Box', type: 'Part::Box', shape: 'Box.brp' }]),
		'GuiDocument.xml': guiDocumentXml({ Box: { properties: look } }),
		'Box.brp': 'a',
		...files,
	}), {})
	return object3D.children[0].children[0]
}

/**
 * @param {object} mesh - A mesh
 * @return {string|string[]} Its colour, or each of its colours in the order drawn
 */
const colours = (mesh) => (Array.isArray(mesh.material)
	? mesh.material.map((material) => material.color.getHexString(SRGBColorSpace))
	: mesh.material.color.getHexString(SRGBColorSpace))

beforeEach(() => {
	getOcct.mockResolvedValue({ ReadBrepFile: () => occtBox() })
})

test('a part has its ShapeColor', async () => {
	expect(colours(await boxShown(shapeColour(0xcc3300)))).toBe('cc3300')
})

test('a part with no colour saved keeps the default grey', async () => {
	expect(colours(await boxShown(''))).toBe('888888')
})

test('a see-through part is drawn see-through', async () => {
	const { material } = await boxShown(shapeColour(0xcc3300) + transparency(60))

	expect(material.transparent).toBe(true)
	expect(material.opacity).toBeCloseTo(0.4)
	expect((await boxShown(shapeColour(0xcc3300) + transparency(0))).material.transparent).toBe(false)
})

test('faces have their own colours', async () => {
	const look = shapeColour(0xcccccc) + diffuseColours('DiffuseColor')

	const mesh = await boxShown(look, { DiffuseColor: colourList([0xff0000, 0xcccccc, 0xcccccc, 0x0000ff, 0xcccccc, 0xcccccc]) })

	expect(colours(mesh)).toEqual(['ff0000', 'cccccc', '0000ff'])
	expect(mesh.geometry.groups.map(({ count }) => count)).toEqual([6, 24, 6])
})

test('a list of face colours that does not fit the part leaves it one colour', async () => {
	const look = shapeColour(0x00aa00) + diffuseColours('DiffuseColor')

	expect(colours(await boxShown(look, { DiffuseColor: colourList([0xff0000]) }))).toBe('00aa00')
	expect(colours(await boxShown(look, { DiffuseColor: new Uint8Array([6, 0, 0, 0, 1]) }))).toBe('00aa00')
	expect(colours(await boxShown(look))).toBe('00aa00')
})

test('FreeCAD 1.0\'s ShapeAppearance gives the part\'s colour, and its faces\'', async () => {
	expect(colours(await boxShown(appearance('ShapeAppearance'), { ShapeAppearance: materialList([0x336699]) }))).toBe('336699')

	const faces = await boxShown(appearance('ShapeAppearance'), { ShapeAppearance: materialList([0x336699, 0x336699, 0x336699, 0x336699, 0x336699, 0xffaa00]) })
	expect(colours(faces)).toEqual(['336699', 'ffaa00'])

	const glass = await boxShown(appearance('ShapeAppearance'), { ShapeAppearance: materialList([0x336699], 0.75) })
	expect(glass.material.opacity).toBeCloseTo(0.25)
})

test('a ShapeAppearance that is not what it should be leaves the default grey', async () => {
	expect(colours(await boxShown(appearance('ShapeAppearance'), { ShapeAppearance: new Uint8Array(20) }))).toBe('888888')
	expect(colours(await boxShown(appearance('ShapeAppearance'), { ShapeAppearance: materialList([0x336699], 7) }))).toBe('888888')
})

test('the feature a Body shows has its own colour, or the Body\'s when it has none', async () => {
	const load = async (body, pad) => {
		const { object3D } = await new FcstdLoader().loadModel(fcstd({
			'Document.xml': documentXml([
				{ name: 'Body', type: 'PartDesign::Body', shape: 'Body.brp', group: ['Pad'] },
				{ name: 'Pad', type: 'PartDesign::Pad', shape: 'Pad.brp' },
			]),
			'GuiDocument.xml': guiDocumentXml({ Body: { bodyMode: 0, properties: body }, Pad: { properties: pad } }),
			'Body.brp': 'a',
			'Pad.brp': 'b',
		}), {})
		return colours(object3D.children[0].children[0])
	}

	expect(await load(shapeColour(0x111111), shapeColour(0x00ff00))).toBe('00ff00')
	expect(await load(shapeColour(0x111111), '')).toBe('111111')
})

test('a document FreeCAD saved has the colours of its STEP export, face for face', async () => {
	const occt = await jest.requireActual('occt-import-js')({ locateFile: (name) => path.join(DIST, name) })
	getOcct.mockResolvedValue(occt)
	// The faces of a cube, by the side of it each is on, and their colours
	const sides = (root) => {
		root.updateMatrixWorld(true)
		const middle = new Box3().setFromObject(root).getCenter(new Vector3())
		const found = {}
		root.traverse((mesh) => {
			if (!mesh.isMesh) {
				return
			}
			const { position } = mesh.geometry.attributes
			for (const { start, count, materialIndex } of mesh.geometry.groups) {
				for (let i = start; i < start + count; i += 3) {
					const corners = [0, 1, 2].map((j) => new Vector3().fromBufferAttribute(position, mesh.geometry.index.getX(i + j)))
					const centre = corners[0].add(corners[1]).add(corners[2]).divideScalar(3).applyMatrix4(mesh.matrixWorld).sub(middle)
					const axis = [0, 1, 2].reduce((most, a) => (Math.abs(centre.getComponent(a)) > Math.abs(centre.getComponent(most)) ? a : most), 0)
					found[`${centre.getComponent(axis) < 0 ? '-' : '+'}${'xyz'[axis]}`] = mesh.material[materialIndex].color.getHexString()
				}
			}
		})
		return found
	}

	const document = fs.readFileSync(path.join(SAVED, 'cube.FCStd'))
	const { object3D } = await new FcstdLoader().loadModel(new Uint8Array(document).buffer, {})
	const step = buildGroupFromOccResult(occt.ReadStepFile(new Uint8Array(fs.readFileSync(path.join(SAVED, 'cube.step'))), null), 'test', 'STEP')

	expect(Object.values(sides(object3D)).sort()).toEqual(['0000ff', '00aa00', 'cccccc', 'cccccc', 'cccccc', 'ff0000'])
	expect(sides(object3D)).toEqual(sides(step))
})
