/**
 * A FreeCAD document's parts stand where FreeCAD shows them.
 *
 * A `.brp` holds a shape where its own Placement puts it, but nothing of the App::Part,
 * Body or assembly it is in: those move it on screen only. The loader took every shape to
 * be in world space, so parts moved by their container were all drawn on top of each other.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Box3, Vector3 } from 'three'
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import FcstdLoader from '../../../src/loaders/types/fcstd.js'
import { getOcct } from '../../../src/loaders/occt-runtime.js'
import { documentXml, fcstd, guiDocumentXml, occtBox } from '../helpers/freecadDocument.js'

jest.mock('../../../src/loaders/occt-runtime.js', () => ({
	...jest.requireActual('../../../src/loaders/occt-runtime.js'),
	getOcct: jest.fn(),
}))

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/**
 * @param {ArrayBuffer} archive - A .fcstd
 * @return {Promise<object>} The model, uncentred, so it stands where the file puts it
 */
async function load(archive) {
	const { object3D } = await new FcstdLoader().loadModel(archive, {})
	object3D.position.set(0, 0, 0)
	object3D.updateMatrixWorld(true)
	return object3D
}

/**
 * @param {object} root - A model
 * @param {string} name - A body's name
 * @return {number[]} The middle of its box, to a thousandth
 */
function middleOf(root, name) {
	const middle = new Box3().setFromObject(root.children.find((body) => body.name === name)).getCenter(new Vector3())
	return middle.toArray().map((value) => Math.round(value * 1000) / 1000 + 0)
}

/** Every `.brp` is a 10 mm box with a corner at the origin */
beforeEach(() => {
	getOcct.mockResolvedValue({ ReadBrepFile: () => occtBox() })
})

test('two App::Parts, one moved, stand apart', async () => {
	const root = await load(fcstd({
		'Document.xml': documentXml([
			{ name: 'Part', type: 'App::Part', group: ['Box'] },
			{ name: 'Box', type: 'Part::Box', shape: 'Box.brp' },
			{ name: 'Part001', type: 'App::Part', group: ['Box001'], placement: { at: [100, 0, 0] } },
			{ name: 'Box001', type: 'Part::Box', shape: 'Box001.brp' },
		]),
		'GuiDocument.xml': guiDocumentXml({ Part: {}, Box: {}, Part001: {}, Box001: {} }),
		'Box.brp': 'a',
		'Box001.brp': 'b',
	}))

	expect(new Box3().setFromObject(root).getSize(new Vector3()).toArray()).toEqual([110, 10, 10])
	expect(middleOf(root, 'Box')).toEqual([5, 5, 5])
	expect(middleOf(root, 'Box001')).toEqual([105, 5, 5])
})

test('a shape\'s own Placement, already in its .brp, is not applied again', async () => {
	const root = await load(fcstd({
		'Document.xml': documentXml([{ name: 'Box', type: 'Part::Box', shape: 'Box.brp', placement: { at: [50, 0, 0] } }]),
		'GuiDocument.xml': guiDocumentXml({ Box: {} }),
		'Box.brp': 'a',
	}))

	expect(middleOf(root, 'Box')).toEqual([5, 5, 5])
})

test('nested containers place a part by all of them, the outermost first, through a plain group too', async () => {
	const root = await load(fcstd({
		'Document.xml': documentXml([
			{ name: 'Assembly', type: 'Assembly::AssemblyObject', group: ['Folder'], placement: { at: [100, 0, 0], angle: 90 } },
			{ name: 'Folder', type: 'App::DocumentObjectGroup', group: ['Part'] },
			{ name: 'Part', type: 'App::Part', group: ['Box'], placement: { at: [20, 0, 0] } },
			{ name: 'Box', type: 'Part::Box', shape: 'Box.brp' },
		]),
		'GuiDocument.xml': guiDocumentXml({ Assembly: {}, Folder: {}, Part: {}, Box: {} }),
		'Box.brp': 'a',
	}))

	// (5, 5, 5) moved 20 along X, turned a quarter about Z, then moved 100 along X
	expect(middleOf(root, 'Box')).toEqual([95, 25, 5])
})

test('a moved Body moves the feature it shows, and in Tip mode its own shape only once', async () => {
	const doc = documentXml([
		{ name: 'Body', type: 'PartDesign::Body', shape: 'Body.brp', group: ['Pad'], placement: { at: [30, 0, 0] } },
		{ name: 'Pad', type: 'PartDesign::Pad', shape: 'Pad.brp' },
	])
	// The Body's own shape is saved where the Body stands; its feature's is not
	getOcct.mockResolvedValue({ ReadBrepFile: (bytes) => occtBox(Buffer.from(bytes).toString() === 'body' ? [30, 0, 0] : [0, 0, 0]) })
	const entries = { 'Document.xml': doc, 'Body.brp': 'body', 'Pad.brp': 'pad' }

	const through = await load(fcstd({ ...entries, 'GuiDocument.xml': guiDocumentXml({ Body: { bodyMode: 0 }, Pad: {} }) }))
	expect(middleOf(through, 'Pad')).toEqual([35, 5, 5])

	const tip = await load(fcstd({ ...entries, 'GuiDocument.xml': guiDocumentXml({ Body: { bodyMode: 1 }, Pad: {} }) }))
	expect(middleOf(tip, 'Body')).toEqual([35, 5, 5])
})

test('parts stand apart too when there is no GuiDocument.xml to say what is shown', async () => {
	const root = await load(fcstd({
		'Document.xml': documentXml([
			{ name: 'Part', type: 'App::Part', group: ['Box'], placement: { at: [0, 0, 40] } },
			{ name: 'Box', type: 'Part::Box', shape: 'Box.brp' },
		]),
		'Box.brp': 'a',
	}))

	expect(middleOf(root, 'Box')).toEqual([5, 5, 45])
})

test('containers linked in a circle do not hang the loader', async () => {
	const root = await load(fcstd({
		'Document.xml': documentXml([
			{ name: 'A', type: 'App::Part', group: ['B'], placement: { at: [1, 0, 0] } },
			{ name: 'B', type: 'App::Part', group: ['A', 'Box'], placement: { at: [2, 0, 0] } },
			{ name: 'Box', type: 'Part::Box', shape: 'Box.brp' },
		]),
		'Box.brp': 'a',
	}))

	expect(root.children).toHaveLength(1)
})

test('a document FreeCAD saved, its box put in its moved App::Part, read with OCCT itself', async () => {
	const actual = jest.requireActual('occt-import-js')
	const DIST = path.resolve(process.cwd(), 'node_modules/occt-import-js/dist')
	getOcct.mockResolvedValue(await actual({ locateFile: (name) => path.join(DIST, name) }))
	const saved = unzipSync(new Uint8Array(fs.readFileSync(path.join(DIST, '../test/testfiles/cube-fcstd/cube.FCStd'))))
	const doc = strFromU8(saved['Document.xml'])
	const part = doc.indexOf('<Object name="Part"')
	const moved = doc.slice(0, part) + doc.slice(part)
		.replace(/<LinkList count="0">\s*<\/LinkList>/, '<LinkList count="1"><Link value="Box"/></LinkList>')
		.replace('Px="0.0000000000000000"', 'Px="100.0000000000000000"')

	const root = await load(fcstd({ ...saved, 'Document.xml': moved }))

	const box = new Box3().setFromObject(root)
	expect(box.min.x).toBeCloseTo(100, 3)
	expect(box.max.x).toBeCloseTo(110, 3)
})
