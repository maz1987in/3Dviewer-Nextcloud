/**
 * The FCSTD loader reads the geometry FreeCAD actually writes.
 *
 * An FCStd file is a ZIP holding Document.xml and one B-Rep file per body. FreeCAD saves
 * those bodies as `.brp` (for example `PartShape.brp`); the loader looked only for
 * `.brep`, so every real FreeCAD document failed with "contains no .brep geometry
 * entries", in the viewer and in the thumbnail worker alike. Both extensions are read now.
 *
 * The archives are made here with fflate, which three ships; OCCT itself is replaced by
 * a stand-in that records which entries it was asked to read.
 */

import { zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import FcstdLoader from '../../../src/loaders/types/fcstd.js'
import { fileProperties } from '../../../src/utils/fileProperties.js'

const mockReadBrepFile = jest.fn()

jest.mock('../../../src/loaders/occt-runtime.js', () => {
	const actual = jest.requireActual('../../../src/loaders/occt-runtime.js')
	return {
		...actual,
		getOcct: async () => ({ ReadBrepFile: mockReadBrepFile }),
	}
})

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/** What OCCT returns for a body: one triangle. */
const ONE_TRIANGLE = {
	success: true,
	root: { name: 'body', meshes: [0], children: [] },
	meshes: [{
		name: 'tri',
		attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] } },
		index: { array: [0, 1, 2] },
	}],
}

/**
 * @param {Record<string, string>} entries - Entry name to text content
 * @return {ArrayBuffer} The ZIP archive
 */
function fcstd(entries) {
	// Copied into this realm's Uint8Array: under jsdom, TextEncoder's arrays come from
	// another realm, and fflate takes anything that is not its own kind for a folder
	const encoded = Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, new Uint8Array(Buffer.from(text, 'utf8'))]))
	const zip = zipSync(encoded)
	return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength)
}

/**
 * @return {string[]} The text of every entry OCCT was asked to read, in order
 */
const readEntries = () => mockReadBrepFile.mock.calls.map(([bytes]) => Buffer.from(bytes).toString('utf8'))

beforeEach(() => {
	mockReadBrepFile.mockReset()
	mockReadBrepFile.mockReturnValue(ONE_TRIANGLE)
})

test('reads the .brp bodies FreeCAD saves', async () => {
	const archive = fcstd({
		'Document.xml': '<Document/>',
		'PartShape.brp': 'body one',
		'PartShape1.brp': 'body two',
	})

	const result = await new FcstdLoader().loadModel(archive, {})

	expect(readEntries()).toEqual(['body one', 'body two'])
	expect(result.object3D.children.map(group => group.name)).toEqual(['PartShape', 'PartShape1'])
})

test('still reads .brep bodies, and both kinds side by side', async () => {
	const archive = fcstd({
		'Document.xml': '<Document/>',
		'Old.brep': 'brep body',
		'New.BRP': 'brp body',
	})

	const result = await new FcstdLoader().loadModel(archive, {})

	expect(readEntries().sort()).toEqual(['brep body', 'brp body'])
	expect(result.object3D.children.map(group => group.name).sort()).toEqual(['New', 'Old'])
})

test('an archive with no B-Rep body at all is still an error', async () => {
	const archive = fcstd({ 'Document.xml': '<Document/>', 'GuiDocument.xml': '<GuiDocument/>' })

	await expect(new FcstdLoader().loadModel(archive, {})).rejects.toMatchObject({ type: 'empty', cause: expect.objectContaining({ message: expect.stringMatching(/no \.brep or \.brp geometry/) }) })
	expect(mockReadBrepFile).not.toHaveBeenCalled()
})

/*
 * FreeCAD stores a shape for every feature, not only the visible result: a PartDesign
 * Body with a Pad and a Pocket stores the Pad's solid, the Pocket's result, the tool the
 * Pocket cut away and the Body's own copy of its tip. Drawing every entry put them all
 * on top of each other, with the cutting tool sticking out of the part. Only what
 * GuiDocument.xml shows is drawn now, matched to its file through Document.xml.
 */

/**
 * A Document.xml in FreeCAD's layout: the object list with types, then each object's
 * properties, its `Shape` (and any other shape property) naming a file in the archive.
 *
 * @param {Array<{name: string, type: string, shapes?: Record<string, string>, group?: string[], links?: Record<string, string>, label?: string, properties?: string}>} objects -
 *   Each object, its shape properties, the members of a container (`Group`), the
 *   objects a boolean uses (`Base`, `Tool`) or a Body's `Tip`, its label (escaped; its
 *   name when not given) and any other `<Property>` elements, as XML
 * @return {string} The document
 */
function documentXml(objects) {
	const list = objects.map(({ name, type }) => `<Object type="${type}" name="${name}" id="1"/>`).join('')
	const data = objects.map(({ name, shapes = {}, group, links = {}, label = name, properties = '' }) => `<Object name="${name}"><Properties Count="1">${properties}${
		Object.entries(shapes).map(([property, file]) => `<Property name="${property}" type="Part::PropertyPartShape"><Part file="${file}"/></Property>`).join('')
	}${group ? `<Property name="Group" type="App::PropertyLinkList"><LinkList count="${group.length}">${group.map(member => `<Link value="${member}"/>`).join('')}</LinkList></Property>` : ''}${
		Object.entries(links).map(([property, target]) => `<Property name="${property}" type="App::PropertyLink"><Link value="${target}"/></Property>`).join('')
	}<Property name="Label" type="App::PropertyString" status="134217728"><String value="${label}"/></Property></Properties></Object>`).join('')
	return `<?xml version='1.0' encoding='utf-8'?>
<Document SchemaVersion="4"><Properties Count="0"/><Objects Count="${objects.length}">${list}</Objects><ObjectData Count="${objects.length}">${data}</ObjectData></Document>`
}

/**
 * A GuiDocument.xml in FreeCAD's layout: one view provider per object.
 *
 * @param {Record<string, {visible?: boolean, bodyMode?: number}>} providers - By object name
 * @return {string} The document
 */
function guiDocumentXml(providers) {
	const body = Object.entries(providers).map(([name, { visible, bodyMode }]) => `<ViewProvider name="${name}" expanded="0"><Properties Count="2">${
		bodyMode === undefined ? '' : `<Property name="DisplayModeBody" type="App::PropertyEnumeration" status="1"><Integer value="${bodyMode}"/></Property>`
	}${visible === undefined ? '' : `<Property name="Visibility" type="App::PropertyBool" status="1"><Bool value="${visible}"/></Property>`}</Properties></ViewProvider>`).join('')
	return `<?xml version='1.0' encoding='utf-8'?>
<Document SchemaVersion="1"><ViewProviderData Count="${Object.keys(providers).length}">${body}</ViewProviderData></Document>`
}

/** A Body whose Pocket is its tip, as PartDesign saves it. */
const PART_DESIGN = documentXml([
	{ name: 'Body', type: 'PartDesign::Body', shapes: { Shape: 'Body.Shape.brp' } },
	{ name: 'Sketch', type: 'Sketcher::SketchObject', shapes: { Shape: 'Sketch.Shape.brp' } },
	{ name: 'Pad', type: 'PartDesign::Pad', shapes: { AddSubShape: 'Pad.AddSubShape.brp', Shape: 'Pad.Shape.brp' } },
	{ name: 'Pocket', type: 'PartDesign::Pocket', shapes: { AddSubShape: 'Pocket.AddSubShape.brp', Shape: 'Pocket.Shape.brp' } },
])

const PART_DESIGN_BODIES = {
	'Body.Shape.brp': 'body copy of the tip',
	'Sketch.Shape.brp': 'sketch wire',
	'Pad.AddSubShape.brp': 'pad tool',
	'Pad.Shape.brp': 'pad solid',
	'Pocket.AddSubShape.brp': 'pocket tool',
	'Pocket.Shape.brp': 'pocket result',
}

/** As FreeCAD leaves it: the Body and its tip shown, every earlier feature hidden. */
const PART_DESIGN_GUI = guiDocumentXml({
	Body: { visible: true, bodyMode: 0 },
	Sketch: { visible: false },
	Pad: { visible: false },
	Pocket: { visible: true },
})

describe('FreeCAD visibility', () => {
	test('draws only the shown result, not the earlier features, the tools or the Body\'s copy', async () => {
		const archive = fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': PART_DESIGN_GUI, ...PART_DESIGN_BODIES })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(readEntries()).toEqual(['pocket result'])
		expect(result.object3D.children.map(group => group.name)).toEqual(['Pocket'])
	})

	test('a hidden body is left out and a visible one drawn, with two bodies side by side', async () => {
		const archive = fcstd({
			'Document.xml': documentXml([
				{ name: 'Box', type: 'Part::Box', shapes: { Shape: 'PartShape.brp' } },
				{ name: 'Cylinder', type: 'Part::Cylinder', shapes: { Shape: 'PartShape1.brp' } },
			]),
			'GuiDocument.xml': guiDocumentXml({ Box: { visible: true }, Cylinder: { visible: false } }),
			'PartShape.brp': 'box',
			'PartShape1.brp': 'cylinder',
		})

		await new FcstdLoader().loadModel(archive, {})

		expect(readEntries()).toEqual(['box'])
	})

	test('a Body in Tip mode draws its own shape', async () => {
		const gui = guiDocumentXml({ Body: { visible: true, bodyMode: 1 }, Sketch: { visible: false }, Pad: { visible: false }, Pocket: { visible: false } })
		const archive = fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': gui, ...PART_DESIGN_BODIES })

		await new FcstdLoader().loadModel(archive, {})

		expect(readEntries()).toEqual(['body copy of the tip'])
	})

	test('an object without a saved Visibility, or without a view provider, counts as shown', async () => {
		const archive = fcstd({
			'Document.xml': documentXml([
				{ name: 'Box', type: 'Part::Box', shapes: { Shape: 'Box.Shape.brp' } },
				{ name: 'Cut', type: 'Part::Cut', shapes: { Shape: 'Cut.Shape.brp' } },
				{ name: 'Tool', type: 'Part::Box', shapes: { Shape: 'Tool.Shape.brp' } },
			]),
			'GuiDocument.xml': guiDocumentXml({ Box: {}, Tool: { visible: false } }),
			'Box.Shape.brp': 'box',
			'Cut.Shape.brp': 'cut',
			'Tool.Shape.brp': 'tool',
		})

		await new FcstdLoader().loadModel(archive, {})

		expect(readEntries()).toEqual(['box', 'cut'])
	})

	describe('containers', () => {
		test('a hidden Body hides its tip, which stays flagged visible: only the Cut that used it is drawn', async () => {
			// What FreeCAD leaves after Part → Cut of two Bodies: both Bodies hidden, their
			// tips still flagged visible, the Cut shown
			const archive = fcstd({
				'Document.xml': documentXml([
					{ name: 'Body', type: 'PartDesign::Body', shapes: { Shape: 'Body.Shape.brp' }, group: ['Pad'] },
					{ name: 'Pad', type: 'PartDesign::Pad', shapes: { Shape: 'Pad.Shape.brp' } },
					{ name: 'Body001', type: 'PartDesign::Body', shapes: { Shape: 'Body001.Shape.brp' }, group: ['Pad001'] },
					{ name: 'Pad001', type: 'PartDesign::Pad', shapes: { Shape: 'Pad001.Shape.brp' } },
					{ name: 'Cut', type: 'Part::Cut', shapes: { Shape: 'Cut.Shape.brp' }, links: { Base: 'Body', Tool: 'Body001' } },
				]),
				'GuiDocument.xml': guiDocumentXml({
					Body: { visible: false, bodyMode: 0 },
					Pad: { visible: true },
					Body001: { visible: false, bodyMode: 0 },
					Pad001: { visible: true },
					Cut: { visible: true },
				}),
				'Body.Shape.brp': 'base body',
				'Pad.Shape.brp': 'base tip',
				'Body001.Shape.brp': 'tool body',
				'Pad001.Shape.brp': 'tool tip',
				'Cut.Shape.brp': 'cut',
			})

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(['cut'])
		})

		test('a hidden App::Part hides the Bodies and shapes inside it, at any depth', async () => {
			const archive = fcstd({
				'Document.xml': documentXml([
					{ name: 'Part', type: 'App::Part', group: ['Body', 'Box'] },
					{ name: 'Body', type: 'PartDesign::Body', shapes: { Shape: 'Body.Shape.brp' }, group: ['Pad'] },
					{ name: 'Pad', type: 'PartDesign::Pad', shapes: { Shape: 'Pad.Shape.brp' } },
					{ name: 'Box', type: 'Part::Box', shapes: { Shape: 'Box.Shape.brp' } },
					{ name: 'Part001', type: 'App::Part', group: ['Cylinder'] },
					{ name: 'Cylinder', type: 'Part::Cylinder', shapes: { Shape: 'Cylinder.Shape.brp' } },
				]),
				'GuiDocument.xml': guiDocumentXml({
					Part: { visible: false },
					Body: { visible: true, bodyMode: 0 },
					Pad: { visible: true },
					Box: { visible: true },
					Part001: { visible: true },
					Cylinder: { visible: true },
				}),
				'Body.Shape.brp': 'body',
				'Pad.Shape.brp': 'pad',
				'Box.Shape.brp': 'box',
				'Cylinder.Shape.brp': 'cylinder',
			})

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(['cylinder'])
		})

		test('a plain group does not hide what it holds: FreeCAD sets each member\'s own flag', async () => {
			const archive = fcstd({
				'Document.xml': documentXml([
					{ name: 'Group', type: 'App::DocumentObjectGroup', group: ['Box'] },
					{ name: 'Box', type: 'Part::Box', shapes: { Shape: 'Box.Shape.brp' } },
				]),
				'GuiDocument.xml': guiDocumentXml({ Group: { visible: false }, Box: { visible: true } }),
				'Box.Shape.brp': 'box',
			})

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(['box'])
		})

		test('a Body in Tip mode draws its own shape and not its shown tip, so the solid is drawn once', async () => {
			const gui = guiDocumentXml({ Body: { visible: true, bodyMode: 1 }, Sketch: { visible: false }, Pad: { visible: false }, Pocket: { visible: true } })
			const doc = documentXml([
				{ name: 'Body', type: 'PartDesign::Body', shapes: { Shape: 'Body.Shape.brp' }, group: ['Sketch', 'Pad', 'Pocket'] },
				{ name: 'Sketch', type: 'Sketcher::SketchObject', shapes: { Shape: 'Sketch.Shape.brp' } },
				{ name: 'Pad', type: 'PartDesign::Pad', shapes: { AddSubShape: 'Pad.AddSubShape.brp', Shape: 'Pad.Shape.brp' } },
				{ name: 'Pocket', type: 'PartDesign::Pocket', shapes: { AddSubShape: 'Pocket.AddSubShape.brp', Shape: 'Pocket.Shape.brp' } },
			])

			await new FcstdLoader().loadModel(fcstd({ 'Document.xml': doc, 'GuiDocument.xml': gui, ...PART_DESIGN_BODIES }), {})

			expect(readEntries()).toEqual(['body copy of the tip'])
		})

		test('containers linked in a circle neither hang the loader nor draw their members', async () => {
			const archive = fcstd({
				'Document.xml': documentXml([
					{ name: 'A', type: 'App::Part', group: ['B'] },
					{ name: 'B', type: 'App::Part', group: ['A', 'Box'] },
					{ name: 'Box', type: 'Part::Box', shapes: { Shape: 'Box.Shape.brp' } },
					{ name: 'Free', type: 'Part::Box', shapes: { Shape: 'Free.Shape.brp' } },
				]),
				'GuiDocument.xml': guiDocumentXml({ A: { visible: true }, B: { visible: true }, Box: { visible: true }, Free: { visible: true } }),
				'Box.Shape.brp': 'box',
				'Free.Shape.brp': 'free',
			})

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(['free'])
		})
	})

	describe('falls back to drawing every entry', () => {
		const everything = Object.values(PART_DESIGN_BODIES)

		test('when there is no GuiDocument.xml, as FreeCADCmd saves none', async () => {
			const archive = fcstd({ 'Document.xml': PART_DESIGN, ...PART_DESIGN_BODIES })

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(everything)
		})

		test('when GuiDocument.xml or Document.xml cannot be parsed', async () => {
			for (const broken of [
				{ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': '<Document><ViewProviderData>' },
				{ 'Document.xml': '<Document><Objects></Document>', 'GuiDocument.xml': PART_DESIGN_GUI },
			]) {
				mockReadBrepFile.mockClear()
				await new FcstdLoader().loadModel(fcstd({ ...broken, ...PART_DESIGN_BODIES }), {})
				expect(readEntries()).toEqual(everything)
			}
		})

		test('when everything is hidden', async () => {
			const gui = guiDocumentXml({ Body: { visible: false }, Sketch: { visible: false }, Pad: { visible: false }, Pocket: { visible: false } })

			await new FcstdLoader().loadModel(fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': gui, ...PART_DESIGN_BODIES }), {})

			expect(readEntries()).toEqual(everything)
		})

		test('when the shown shapes are not among the entries', async () => {
			const archive = fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': PART_DESIGN_GUI, 'Renamed.brep': 'renamed' })

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(['renamed'])
		})

		test('when no shown shape can be tessellated, as with only a sketch shown', async () => {
			const gui = guiDocumentXml({ Body: { visible: false }, Sketch: { visible: true }, Pad: { visible: false }, Pocket: { visible: false } })
			mockReadBrepFile.mockImplementation(bytes => (Buffer.from(bytes).toString('utf8') === 'sketch wire'
				? { success: true, meshes: [] }
				: ONE_TRIANGLE))

			const result = await new FcstdLoader().loadModel(fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': gui, ...PART_DESIGN_BODIES }), {})

			expect(readEntries()).toEqual(['sketch wire', ...everything.filter(text => text !== 'sketch wire')])
			expect(result.object3D.children).toHaveLength(5)
		})
	})

	test('fails rather than draw everything when the worker\'s parser refuses a document for its size', async () => {
		const { createWorkerDomParser } = await import('../../../src/thumbnails/workerDomParser.js')
		const original = global.DOMParser
		global.DOMParser = createWorkerDomParser({ maxLength: 100 })
		try {
			const archive = fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': PART_DESIGN_GUI, ...PART_DESIGN_BODIES })

			await expect(new FcstdLoader().loadModel(archive, {})).rejects.toMatchObject({ name: 'XmlTooLargeError' })
			expect(mockReadBrepFile).not.toHaveBeenCalled()
		} finally {
			global.DOMParser = original
		}
	})

	test('reads the same with the thumbnail worker\'s parser', async () => {
		const { WorkerDOMParser } = await import('../../../src/thumbnails/workerDomParser.js')
		const original = global.DOMParser
		global.DOMParser = WorkerDOMParser
		try {
			const archive = fcstd({ 'Document.xml': PART_DESIGN, 'GuiDocument.xml': PART_DESIGN_GUI, ...PART_DESIGN_BODIES })

			await new FcstdLoader().loadModel(archive, {})

			expect(readEntries()).toEqual(['pocket result'])
		} finally {
			global.DOMParser = original
		}
	})
})

describe('FreeCAD names and properties', () => {
	/** The data the loader kept for each drawn body, by the body's name */
	const kept = (result) => Object.fromEntries(result.object3D.children.map((group) => [group.name, fileProperties(group)]))

	/** A Box as FreeCAD 0.20 saves it, with a few values of each kind beside its own */
	const BOX_PROPERTIES = [
		'<Property name="AttacherType" type="App::PropertyString" status="8"><String value="Attacher::AttachEngine3D"/></Property>',
		'<Property name="ExpressionEngine" type="App::PropertyExpressionEngine" status="67108864"><ExpressionEngine count="0"></ExpressionEngine></Property>',
		'<Property name="Height" type="App::PropertyLength"><Float value="10.0000000000000000"/></Property>',
		'<Property name="Label2" type="App::PropertyString" status="67108992"><String value="Main bracket"/></Property>',
		'<Property name="MapMode" type="App::PropertyEnumeration"><Integer value="0"/></Property>',
		'<Property name="Placement" type="App::PropertyPlacement" status="8388608"><PropertyPlacement Px="10.0" Py="0.0" Pz="5.0" Q0="0" Q1="0" Q2="0.7071067811865475" Q3="0.7071067811865476" A="1.5707963267948966" Ox="0.0" Oy="0.0" Oz="1.0"/></Property>',
		'<Property name="Refine" type="App::PropertyBool"><Bool value="true"/></Property>',
		'<Property name="Angle" type="App::PropertyAngle"><Float value="30"/></Property>',
		'<Property name="Area" type="App::PropertyArea"><Float value="2"/></Property>',
		'<Property name="Count" type="App::PropertyInteger"><Integer value="3"/></Property>',
		'<Property name="Share" type="App::PropertyPercent"><Integer value="40"/></Property>',
		'<Property name="Uid" type="App::PropertyUUID"><Uuid value="2f37f545"/></Property>',
		'<Property name="Tags" type="App::PropertyStringList"><StringList count="2"><String value="a"/><String value="b"/></StringList></Property>',
		'<Property name="Axis" type="App::PropertyVectorDistance"><PropertyVector valueX="0" valueY="1" valueZ="0"/></Property>',
		'<Property name="Finish" type="App::PropertyEnumeration"><Integer value="1" CustomEnum="true"/><CustomEnumList count="2"><Enum value="Matte"/><Enum value="Gloss"/></CustomEnumList></Property>',
		'<Property name="Support" type="App::PropertyLinkSubList"><LinkSubList count="0"></LinkSubList></Property>',
		'<Property name="Material" type="App::PropertyLink"><Link value="Steel"/></Property>',
		'<Property name="Nothing" type="App::PropertyLink"><Link value=""/></Property>',
		'<Property name="Visibility" type="App::PropertyBool" status="648"><Bool value="true"/></Property>',
		'<Property name="Hidden" type="App::PropertyString" status="67108864"><String value="hidden by its type"/></Property>',
		'<Property name="PartNumber" type="App::PropertyString" group="Base" doc="" attr="0" ro="0" hide="0" status="2097152"><String value="BR-1"/></Property>',
		'<Property name="Supplier" type="App::PropertyString" group="Purchasing" doc="" attr="0" ro="0" hide="0" status="2097152"><String value="Acme"/></Property>',
		'<Property name="Secret" type="App::PropertyString" group="Base" doc="" attr="0" ro="0" hide="1" status="2097160"><String value="no"/></Property>',
	].join('')

	const boxDocument = (label = 'Bracket') => documentXml([
		{ name: 'Box', type: 'Part::Box', shapes: { Shape: 'PartShape.brp' }, label, properties: BOX_PROPERTIES },
		{ name: 'Steel', type: 'App::MaterialObject', label: 'Steel 1.4301' },
	])

	test('names a body by its object\'s label, and keeps the object\'s type, description and properties', async () => {
		const archive = fcstd({ 'Document.xml': boxDocument(), 'GuiDocument.xml': guiDocumentXml({ Box: { visible: true } }), 'PartShape.brp': 'box' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(result.object3D.children.map(group => group.name)).toEqual(['Bracket'])
		const box = kept(result).Bracket
		expect(box).toMatchObject({ kind: 'freecad', type: 'Part::Box', description: 'Main bracket' })
		expect(box.groups).toEqual([
			{
				name: null,
				properties: [
					{ name: 'Height', value: { number: 10, unit: 'mm' } },
					{ name: 'Placement', value: { placement: { position: [10, 0, 5], angle: Math.PI / 2, axis: [0, 0, 1] } } },
					{ name: 'Refine', value: { bool: true } },
					{ name: 'Angle', value: { number: 30, unit: '°' } },
					{ name: 'Area', value: { number: 2, unit: 'mm²' } },
					{ name: 'Count', value: { number: 3 } },
					{ name: 'Share', value: { number: 40, unit: '%' } },
					{ name: 'Uid', value: { text: '2f37f545' } },
					{ name: 'Tags', value: { list: ['a', 'b'] } },
					{ name: 'Axis', value: { vector: [0, 1, 0], unit: 'mm' } },
					{ name: 'Finish', value: { text: 'Gloss' } },
					{ name: 'Material', value: { text: 'Steel 1.4301' } },
				],
			},
			{ name: 'Base', properties: [{ name: 'PartNumber', value: { text: 'BR-1' } }] },
			{ name: 'Purchasing', properties: [{ name: 'Supplier', value: { text: 'Acme' } }] },
		])
	})

	test('names a Body\'s solid after the Body, whose tip it is', async () => {
		const doc = documentXml([
			{ name: 'Body', type: 'PartDesign::Body', shapes: { Shape: 'Body.Shape.brp' }, group: ['Pad', 'Pocket'], links: { Tip: 'Pocket' }, label: 'Housing' },
			{ name: 'Pad', type: 'PartDesign::Pad', shapes: { Shape: 'Pad.Shape.brp' } },
			{ name: 'Pocket', type: 'PartDesign::Pocket', shapes: { Shape: 'Pocket.Shape.brp' }, label: 'Pocket001' },
		])
		const gui = guiDocumentXml({ Body: { visible: true, bodyMode: 0 }, Pad: { visible: false }, Pocket: { visible: true } })
		const archive = fcstd({ 'Document.xml': doc, 'GuiDocument.xml': gui, 'Body.Shape.brp': 'body copy', 'Pad.Shape.brp': 'pad', 'Pocket.Shape.brp': 'pocket result' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(readEntries()).toEqual(['pocket result'])
		expect(result.object3D.children.map(group => group.name)).toEqual(['Housing'])
		expect(kept(result).Housing).toMatchObject({ type: 'PartDesign::Body' })
		expect(kept(result).Housing.groups[0].properties).toContainEqual({ name: 'Tip', value: { text: 'Pocket001' } })
	})

	test('names only a Body\'s solid after the Body: the tip\'s cutting tool keeps the feature\'s name', async () => {
		const doc = documentXml([
			{ name: 'Body', type: 'PartDesign::Body', group: ['Pocket'], links: { Tip: 'Pocket' }, label: 'Housing' },
			{ name: 'Pocket', type: 'PartDesign::Pocket', shapes: { AddSubShape: 'Pocket.AddSubShape.brp', Shape: 'Pocket.Shape.brp' }, label: 'Pocket001' },
		])
		// No GuiDocument.xml, as FreeCADCmd saves: every shape is drawn
		const archive = fcstd({ 'Document.xml': doc, 'Pocket.AddSubShape.brp': 'pocket tool', 'Pocket.Shape.brp': 'pocket result' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(result.object3D.children.map(group => group.name).sort()).toEqual(['Housing', 'Pocket001'])
		expect(kept(result).Pocket001).toMatchObject({ type: 'PartDesign::Pocket' })
	})

	test('leaves out a quantity whose unit it does not know, rather than show a bare number', async () => {
		const doc = documentXml([{
			name: 'Box',
			type: 'Part::Box',
			shapes: { Shape: 'PartShape.brp' },
			properties: '<Property name="Pressure" type="App::PropertyPressure"><Float value="1000"/></Property>'
				+ '<Property name="Ratio" type="App::PropertyFloat"><Float value="0.5"/></Property>'
				+ '<Property name="Steps" type="App::PropertyIntegerConstraint"><Integer value="4"/></Property>',
		}])
		const archive = fcstd({ 'Document.xml': doc, 'PartShape.brp': 'box' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(kept(result).Box.groups[0].properties).toEqual([
			{ name: 'Ratio', value: { number: 0.5 } },
			{ name: 'Steps', value: { number: 4 } },
		])
	})

	/**
	 * Run a load while watching each read of a property's type, which only describing an
	 * object's properties makes, and optionally failing it.
	 *
	 * @param {ArrayBuffer} archive - The FCStd
	 * @param {boolean} fail - Whether a read throws
	 * @return {Promise<{result: object, described: Set<string>}>} The load, and the objects described
	 */
	async function watchingDescription(archive, fail = false) {
		const described = new Set()
		const original = Element.prototype.getAttribute
		const spy = jest.spyOn(Element.prototype, 'getAttribute').mockImplementation(function(name) {
			if (name === 'type' && this.nodeName === 'Property') {
				described.add(original.call(this.parentNode.parentNode, 'name'))
				if (fail) {
					throw new Error('broken document')
				}
			}
			return original.call(this, name)
		})
		try {
			return { result: await new FcstdLoader().loadModel(archive, {}), described }
		} finally {
			spy.mockRestore()
		}
	}

	test('describes only the bodies it draws', async () => {
		// PART_DESIGN, each object with a property of its own to describe
		const length = '<Property name="Length" type="App::PropertyLength"><Float value="1"/></Property>'
		const doc = documentXml([
			{ name: 'Body', type: 'PartDesign::Body', shapes: { Shape: 'Body.Shape.brp' }, properties: length },
			{ name: 'Sketch', type: 'Sketcher::SketchObject', shapes: { Shape: 'Sketch.Shape.brp' }, properties: length },
			{ name: 'Pad', type: 'PartDesign::Pad', shapes: { AddSubShape: 'Pad.AddSubShape.brp', Shape: 'Pad.Shape.brp' }, properties: length },
			{ name: 'Pocket', type: 'PartDesign::Pocket', shapes: { AddSubShape: 'Pocket.AddSubShape.brp', Shape: 'Pocket.Shape.brp' }, properties: length },
		])
		const archive = fcstd({ 'Document.xml': doc, 'GuiDocument.xml': PART_DESIGN_GUI, ...PART_DESIGN_BODIES })

		const { described } = await watchingDescription(archive)

		expect(described).toEqual(new Set(['Pocket']))
	})

	test('still loads, with the files\' names, when Document.xml cannot be described', async () => {
		const archive = fcstd({ 'Document.xml': boxDocument(), 'GuiDocument.xml': guiDocumentXml({ Box: { visible: true } }), 'PartShape.brp': 'box' })

		const { result } = await watchingDescription(archive, true)

		expect(readEntries()).toEqual(['box'])
		expect(result.object3D.children.map(group => group.name)).toEqual(['PartShape'])
		expect(kept(result).PartShape).toBeNull()
	})

	test('reads a label with escaped characters as the text it is', async () => {
		const archive = fcstd({ 'Document.xml': boxDocument('Bolt &amp; nut &lt;M8&gt;'), 'GuiDocument.xml': guiDocumentXml({ Box: { visible: true } }), 'PartShape.brp': 'box' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(result.object3D.children.map(group => group.name)).toEqual(['Bolt & nut <M8>'])
	})

	test('keeps the file\'s name, and nothing else, for a body no object names', async () => {
		const archive = fcstd({ 'Document.xml': boxDocument(), 'PartShape.brp': 'box', 'Other.brp': 'other' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(result.object3D.children.map(group => group.name)).toEqual(['Bracket', 'Other'])
		expect(kept(result).Other).toBeNull()
	})

	test('names and describes the bodies when GuiDocument.xml is missing', async () => {
		const archive = fcstd({ 'Document.xml': boxDocument(), 'PartShape.brp': 'box' })

		const result = await new FcstdLoader().loadModel(archive, {})

		expect(kept(result).Bracket).toMatchObject({ type: 'Part::Box' })
	})

	test('reads the same with the thumbnail worker\'s parser', async () => {
		const { WorkerDOMParser } = await import('../../../src/thumbnails/workerDomParser.js')
		const original = global.DOMParser
		global.DOMParser = WorkerDOMParser
		try {
			const archive = fcstd({ 'Document.xml': boxDocument('Bolt &amp; nut'), 'GuiDocument.xml': guiDocumentXml({ Box: { visible: true } }), 'PartShape.brp': 'box' })

			const result = await new FcstdLoader().loadModel(archive, {})

			expect(result.object3D.children.map(group => group.name)).toEqual(['Bolt & nut'])
			expect(kept(result)['Bolt & nut'].groups.map((group) => group.name)).toEqual([null, 'Base', 'Purchasing'])
		} finally {
			global.DOMParser = original
		}
	})
})
