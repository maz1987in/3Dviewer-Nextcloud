/**
 * The parts a FreeCAD document places as links (App::Link) are drawn.
 *
 * A link has no shape of its own, only the object it shows and where: an assembly's
 * components and repeated bolts were left out without a word, and a document of nothing but
 * links showed every shape stored in it, the hidden originals too.
 */
import { Box3, Vector3 } from 'three'
import FcstdLoader from '../../../src/loaders/types/fcstd.js'
import { facesOf } from '../../../src/loaders/brepFaces.js'
import { getOcct } from '../../../src/loaders/occt-runtime.js'
import { fileProperties } from '../../../src/utils/fileProperties.js'
import { documentXml, fcstd, guiDocumentXml, occtBox, placementXml } from '../helpers/freecadDocument.js'

jest.mock('../../../src/loaders/occt-runtime.js', () => ({
	...jest.requireActual('../../../src/loaders/occt-runtime.js'),
	getOcct: jest.fn(),
}))

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const read = jest.fn()

/** A `.brp` here is the X its 10 mm box starts at */
beforeEach(() => {
	read.mockReset()
	read.mockImplementation((bytes) => occtBox([Number(Buffer.from(bytes).toString()), 0, 0]))
	getOcct.mockResolvedValue({ ReadBrepFile: read })
})

/**
 * @param {string} target - The object linked to
 * @param {object} [options] - The link's placement, whether it keeps the target's own, the
 *   file the target is in, and other properties as XML
 * @return {string} A link's properties, as FreeCAD saves them
 */
function link(target, { placement = {}, transform = false, file = '', more = '' } = {}) {
	return `<Property name="LinkedObject" type="App::PropertyXLink"><XLink file="${file}" stamp="" name="${target}"/></Property>${
		placementXml('LinkPlacement', placement)}<Property name="LinkTransform" type="App::PropertyBool"><Bool value="${transform}"/></Property>${more}`
}

const integer = (name, value) => `<Property name="${name}" type="App::PropertyIntegerConstraint"><Integer value="${value}"/></Property>`
const linkList = (name, names) => `<Property name="${name}" type="App::PropertyLinkList"><LinkList count="${names.length}">${names.map((to) => `<Link value="${to}"/>`).join('')}</LinkList></Property>`
const bits = (value) => `<Property name="VisibilityList" type="App::PropertyBoolList"><BoolList value="${value}"/></Property>`

/**
 * @param {number[][]} places - Where each element is
 * @return {Buffer} A PlacementList as FreeCAD saves it: each a position and a quaternion
 */
function placementList(places) {
	const bytes = Buffer.alloc(4 + 56 * places.length)
	bytes.writeUInt32LE(places.length, 0)
	places.forEach((at, i) => [...at, 0, 0, 0, 1].forEach((value, j) => bytes.writeDoubleLE(value, 4 + 56 * i + 8 * j)))
	return bytes
}

/**
 * @param {object[]} objects - The document's objects
 * @param {object} providers - Their view providers
 * @param {Record<string, string|Uint8Array>} files - Their files
 * @return {Promise<object>} What the loader gives, its model where the file puts it
 */
async function load(objects, providers, files) {
	const result = await new FcstdLoader().loadModel(fcstd({
		'Document.xml': documentXml(objects),
		'GuiDocument.xml': guiDocumentXml(providers),
		...files,
	}), {})
	result.object3D.position.set(0, 0, 0)
	result.object3D.updateMatrixWorld(true)
	return result
}

/**
 * @param {object} node - A part
 * @return {number[]} Its lowest corner, to a thousandth
 */
const cornerOf = (node) => new Box3().setFromObject(node).min.toArray().map((value) => Math.round(value * 1000) / 1000 + 0)

/**
 * @param {object} root - A model
 * @return {Array} The name and the lowest corner of each of its bodies
 */
const placed = (root) => root.children.map((body) => [body.name, cornerOf(body)])

const PLATE = { name: 'Plate', type: 'Part::Box', shape: 'Plate.brp' }
const BOLT = { name: 'Bolt', type: 'Part::Box', shape: 'Bolt.brp' }

test('a link to a hidden part draws it where the link is, under the link\'s name', async () => {
	const { object3D } = await load(
		[{ name: 'Link', type: 'App::Link', label: 'Left bolt', properties: link('Bolt', { placement: { at: [50, 0, 0] } }) }, PLATE, BOLT],
		{ Plate: {}, Bolt: { visible: false }, Link: {} },
		{ 'Plate.brp': '0', 'Bolt.brp': '0' },
	)

	expect(placed(object3D)).toEqual([['Plate', [0, 0, 0]], ['Left bolt', [50, 0, 0]]])
	expect(fileProperties(object3D.children[1])).toMatchObject({ type: 'Part::Box' })
})

test('a link stands in for its target\'s own placement, unless it keeps it', async () => {
	// The Bolt stands at 7, and its .brp has it there
	const bolt = { ...BOLT, placement: { at: [7, 0, 0] } }
	const { object3D } = await load(
		[bolt, { name: 'In place', type: 'App::Link', properties: link('Bolt', { placement: { at: [50, 0, 0] } }) },
			{ name: 'Moved with', type: 'App::Link', properties: link('Bolt', { placement: { at: [50, 0, 0] }, transform: true }) }],
		{ Bolt: { visible: false } },
		{ 'Bolt.brp': '7' },
	)

	expect(placed(object3D)).toEqual([['In place', [50, 0, 0]], ['Moved with', [57, 0, 0]]])
})

test('a shape linked many times is read once', async () => {
	const links = [1, 2, 3].map((i) => ({ name: `Link${i}`, type: 'App::Link', properties: link('Bolt', { placement: { at: [20 * i, 0, 0] } }) }))
	const { object3D } = await load([BOLT, ...links], { Bolt: {} }, { 'Bolt.brp': '0' })

	expect(read).toHaveBeenCalledTimes(1)
	expect(placed(object3D).map(([, [x]]) => x)).toEqual([0, 20, 40, 60])
	const shapes = new Set(object3D.children.map((body) => body.children[0].geometry))
	expect(shapes.size).toBe(1)
	// Its faces, whose borders are drawn as its edges
	expect(facesOf([...shapes][0])).not.toBeNull()
})

test('a document of nothing but links does not draw the hidden originals and steps', async () => {
	const { object3D } = await load(
		[PLATE, BOLT, { name: 'Link', type: 'App::Link', properties: link('Bolt', { placement: { at: [50, 0, 0] } }) }],
		{ Plate: { visible: false }, Bolt: { visible: false }, Link: {} },
		{ 'Plate.brp': '0', 'Bolt.brp': '0' },
	)

	expect(placed(object3D)).toEqual([['Link', [50, 0, 0]]])
})

test('a link to an App::Part draws the parts it shows, each once, moved together', async () => {
	const { object3D } = await load(
		[
			{ name: 'Part', type: 'App::Part', group: ['Folder', 'Plate', 'Bolt', 'Body'], placement: { at: [500, 0, 0] } },
			{ name: 'Folder', type: 'App::DocumentObjectGroup', group: ['Plate'] },
			PLATE, BOLT,
			{ name: 'Body', type: 'PartDesign::Body', shape: 'Body.brp', group: ['Pad'], placement: { at: [0, 30, 0] } },
			{ name: 'Pad', type: 'PartDesign::Pad', shape: 'Pad.brp' },
			{ name: 'Outer', type: 'App::Part', group: ['Link'], placement: { at: [0, 0, 1000] } },
			{ name: 'Link', type: 'App::Link', label: 'Bracket', properties: link('Part', { placement: { at: [100, 0, 0], angle: 90 } }) },
		],
		{ Part: { visible: false }, Bolt: { visible: false }, Body: { bodyMode: 0 } },
		{ 'Plate.brp': '0', 'Bolt.brp': '0', 'Body.brp': '0', 'Pad.brp': '0' },
	)

	expect(object3D.children.map((body) => body.name)).toEqual(['Bracket'])
	// A quarter turn about Z puts a box from 0 to 10 at -10 to 0 in X
	expect(placed(object3D.children[0])).toEqual([['Plate', [90, 0, 1000]], ['Pad', [60, 0, 1000]]])
})

test('an array of links draws each element that is shown', async () => {
	const more = `${integer('ElementCount', 3)}${bits('101')}<Property name="PlacementList" type="App::PropertyPlacementList"><PlacementList file="PlacementList"/></Property>`
	const { object3D } = await load(
		[BOLT, { name: 'Link', type: 'App::Link', label: 'Bolts', properties: link('Bolt', { placement: { at: [100, 0, 0] }, more }) }],
		{ Bolt: { visible: false } },
		{ 'Bolt.brp': '0', PlacementList: placementList([[0, 0, 0], [20, 0, 0], [40, 0, 0]]) },
	)

	expect(object3D.children.map((body) => body.name)).toEqual(['Bolts'])
	expect(placed(object3D.children[0])).toEqual([['Bolt', [100, 0, 0]], ['Bolt', [140, 0, 0]]])
})

test('an array whose elements are objects of their own draws them once, in the array', async () => {
	const { object3D } = await load(
		[BOLT,
			{ name: 'Link', type: 'App::Link', properties: link('Bolt', { placement: { at: [100, 0, 0] }, more: integer('ElementCount', 2) + linkList('ElementList', ['Link_i0', 'Link_i1']) }) },
			{ name: 'Link_i0', type: 'App::LinkElement', properties: link('Bolt') },
			{ name: 'Link_i1', type: 'App::LinkElement', properties: link('Bolt', { placement: { at: [0, 25, 0] } }) }],
		{ Bolt: { visible: false } },
		{ 'Bolt.brp': '0' },
	)

	expect(object3D.children).toHaveLength(1)
	expect(placed(object3D.children[0]).map(([, corner]) => corner)).toEqual([[100, 0, 0], [100, 25, 0]])
})

test('a link group moves what it holds, which is not drawn again outside it', async () => {
	const { object3D } = await load(
		[PLATE, BOLT, { name: 'Group', type: 'App::LinkGroup', properties: linkList('ElementList', ['Plate', 'Bolt']), placement: { at: [0, 0, 60] } }],
		{},
		{ 'Plate.brp': '0', 'Bolt.brp': '20' },
	)

	expect(object3D.children.map((body) => body.name)).toEqual(['Group'])
	expect(placed(object3D.children[0])).toEqual([['Plate', [0, 0, 60]], ['Bolt', [20, 0, 60]]])
})

test('what is in a part, a Body or a plain group in a link group is not drawn again outside it', async () => {
	const { object3D } = await load(
		[
			{ name: 'Part', type: 'App::Part', group: ['Bolt', 'Link'] }, BOLT,
			{ name: 'Link', type: 'App::Link', properties: link('Bolt', { placement: { at: [40, 0, 0] } }) },
			{ name: 'Body', type: 'PartDesign::Body', shape: 'Body.brp', group: ['Pad'] },
			{ name: 'Pad', type: 'PartDesign::Pad', shape: 'Pad.brp' },
			{ name: 'Folder', type: 'App::DocumentObjectGroup', group: ['Inner'] },
			{ name: 'Inner', type: 'App::DocumentObjectGroup', group: ['Plate', 'Folder'] }, PLATE,
			{ name: 'Group', type: 'App::LinkGroup', properties: linkList('ElementList', ['Part', 'Body', 'Folder']), placement: { at: [0, 0, 60] } },
		],
		{ Body: { bodyMode: 0 } },
		{ 'Plate.brp': '0', 'Bolt.brp': '20', 'Body.brp': '80', 'Pad.brp': '80' },
	)

	expect(object3D.children.map((body) => body.name)).toEqual(['Group'])
	expect(placed(object3D.children[0]).map(([, corner]) => corner)).toEqual([[20, 0, 60], [60, 0, 60], [80, 0, 60], [0, 0, 60]])
})

test('a scaled link is drawn at its scale', async () => {
	const more = '<Property name="ScaleVector" type="App::PropertyVector"><PropertyVector valueX="2" valueY="1" valueZ="3"/></Property>'
	const { object3D } = await load([BOLT, { name: 'Link', type: 'App::Link', properties: link('Bolt', { more }) }], { Bolt: { visible: false } }, { 'Bolt.brp': '0' })

	expect(new Box3().setFromObject(object3D).getSize(new Vector3()).toArray()).toEqual([20, 10, 30])
})

test('a hidden link, and one in a hidden part, are not drawn', async () => {
	const { object3D } = await load(
		[PLATE, { name: 'Link', type: 'App::Link', properties: link('Plate') },
			{ name: 'Part', type: 'App::Part', group: ['Link001'] }, { name: 'Link001', type: 'App::Link', properties: link('Plate') }],
		{ Link: { visible: false }, Part: { visible: false } },
		{ 'Plate.brp': '0' },
	)

	expect(object3D.children.map((body) => body.name)).toEqual(['Plate'])
})

test('links that lead back to themselves do not hang the loader', async () => {
	const { object3D } = await load(
		[PLATE,
			{ name: 'A', type: 'App::Link', properties: link('B') },
			{ name: 'B', type: 'App::Link', properties: link('A') },
			{ name: 'Part', type: 'App::Part', group: ['Self', 'Bolt'] }, BOLT,
			{ name: 'Self', type: 'App::Link', properties: link('Part') },
			{ name: 'Lost', type: 'App::Link', properties: link('Missing') },
			{ name: 'Many', type: 'App::Link', properties: link('A', { more: integer('ElementCount', 2000000000) }) }],
		{},
		{ 'Plate.brp': '0', 'Bolt.brp': '0' },
	)

	expect(object3D.children[0].name).toBe('Plate')
})

test('parts kept in other files are counted', async () => {
	const elsewhere = { name: 'Link', type: 'App::Link', properties: link('Body', { file: 'Bracket.FCStd' }) }

	expect((await load([PLATE, elsewhere], {}, { 'Plate.brp': '0' })).leftOut).toEqual({ inOtherFiles: 1 })
	expect((await load([PLATE], {}, { 'Plate.brp': '0' })).leftOut).toBeUndefined()

	await expect(load([PLATE, elsewhere], { Plate: { visible: false } }, { 'Plate.brp': '0' }))
		.rejects.toMatchObject({ type: 'empty', message: 'This FreeCAD document is made of parts kept in other files, which the viewer does not open.' })
})
