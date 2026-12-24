/**
 * 3MF projects of Bambu Studio, OrcaSlicer and PrusaSlicer: the parts are drawn in the
 * colours of their filaments, and volumes that are only helpers are left out.
 */
import * as THREE from 'three'
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { ThreeMfLoader } from '../../../src/loaders/types/threeMF.js'
import { computeMeshStats } from '../../../src/utils/modelMeasures.js'
import { bambuProject, BOX_TRIANGLES, boxes, prusaProject } from './fixtures/slicerProjects.js'
import { threeMF } from './fixtures/unitFixtures.js'

jest.mock('@nextcloud/router', () => ({
	generateFilePath: (app, type, file) => `/custom_apps/${app}/${type}/${file}`,
	imagePath: (app, p) => `/custom_apps/${app}/img/${p}`,
}))

const load = async (file, filename = 'project.3mf') => (await new ThreeMfLoader()
	.loadModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), { filename })).object3D

const meshesOf = (object) => {
	const meshes = []
	object.traverse((child) => child.isMesh && meshes.push(child))
	return meshes
}
const hex = (material) => '#' + material.color.getHexString().toUpperCase()
const colours = (object) => meshesOf(object).map((mesh) => hex(mesh.material))
const sizeOf = (object) => {
	object.updateMatrixWorld(true)
	return new THREE.Box3().setFromObject(object, true).getSize(new THREE.Vector3()).toArray().map((n) => Math.round(n * 1000) / 1000)
}

const box = boxes([{}])
const block = boxes([{ at: [-10, -10, -10], size: 30 }])

describe('a Bambu Studio or OrcaSlicer project', () => {
	it('draws each part in its filament and leaves out the helper volumes', async () => {
		const object = await load(bambuProject([{
			settings: { name: 'Badge', extruder: 1 },
			volumes: [
				{ mesh: box, settings: { name: 'Body' } },
				{ mesh: boxes([{ at: [10, 0, 0] }]), settings: { name: 'Text &amp; frame', extruder: 2 } },
				{ mesh: block, subtype: 'modifier_part' },
				{ mesh: block, subtype: 'support_blocker' },
				{ mesh: block, subtype: 'support_enforcer' },
				{ mesh: block, subtype: 'negative_part' },
			],
		}]))
		expect(colours(object)).toEqual(['#E03030', '#2050D0'])
		expect(sizeOf(object)).toEqual([20, 10, 10])
		// The names the slicer shows, for the Parts panel
		expect(object.children[0].name).toBe('Badge')
		expect(object.children[0].children.map((part) => part.name)).toEqual(['Body', 'Text & frame'])
	})

	it('takes a part\'s own filament before its object\'s, and the first for one that is not there', async () => {
		const object = await load(bambuProject([
			{ settings: { extruder: 2 }, volumes: [{ mesh: box }, { mesh: box, settings: { extruder: 1 } }, { mesh: box, settings: { extruder: 0 } }] },
			{ settings: { extruder: 9 }, volumes: [{ mesh: box }] },
			{ volumes: [{ mesh: box }] },
		]))
		expect(colours(object)).toEqual(['#2050D0', '#E03030', '#2050D0', '#E03030', '#E03030'])
	})

	it('keeps the filament of each of two objects made of the same mesh', async () => {
		// The second object's component is the first's volume, as they are saved when they share it
		const resources = (path, id) => `<component p:path="/${path}" objectid="${id}"/>`
		const project = bambuProject([{ volumes: [{ mesh: box }] }], {
			files: {
				'3D/3dmodel.model': '<model xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"><resources>'
					+ `<object id="2"><components>${resources('3D/Objects/object_1.model', 1)}</components></object>`
					+ `<object id="3"><components>${resources('3D/Objects/object_1.model', 1)}${resources('3D/Objects/object_1.model', 1)}</components></object>`
					+ '</resources><build><item objectid="2"/><item objectid="3"/><item objectid="2"/></build></model>',
				'Metadata/model_settings.config': '<config><object id="2"><part id="1" subtype="normal_part"/></object>'
					+ '<object id="3"><metadata key="extruder" value="2"/><part id="1" subtype="normal_part"/><part id="1" subtype="modifier_part"/></object></config>',
			},
		})
		const object = await load(project)
		expect(colours(object)).toEqual(['#E03030', '#2050D0', '#E03030'])
		const [first, , copy] = meshesOf(object)
		expect(copy.geometry).toBe(first.geometry)
		expect(copy.material).toBe(first.material)
	})

	it('draws painted faces in the filaments they are painted with, on one mesh', async () => {
		// The top whole in filament 3, a spot on one half of the front in 2
		const painted = boxes([{ paint: { 2: '0C', 3: '0C', 4: '48443' } }])
		const project = bambuProject([{ volumes: [{ mesh: painted, settings: { name: 'Body' } }, { mesh: box }] }], {
			colours: ['#E03030', '#2050D0', '#000000'],
			copies: '<item objectid="3" transform="1 0 0 0 1 0 0 0 1 0 40 0"/>',
		})
		const object = await load(project)
		const [body, plain, copy] = meshesOf(object)
		expect(body.name).toBe('Body')
		expect(body.material.map(hex)).toEqual(['#E03030', '#2050D0', '#5A5A5A'])
		expect(body.material[0]).toBe(plain.material)
		expect(body.geometry.groups).toHaveLength(3)
		expect(computeMeshStats(body)).toMatchObject({ watertight: true, surfaceArea: 600 })
		expect(copy.geometry).toBe(body.geometry)
	})

	it('leaves out a helper beside painted parts, painted or not', async () => {
		const painted = boxes([{ paint: { 0: '8' } }])
		const object = await load(bambuProject([{
			volumes: [{ mesh: painted }, { mesh: block, subtype: 'modifier_part' }, { mesh: painted, subtype: 'negative_part' }, { mesh: box, settings: { extruder: 2 } }],
		}]))
		expect(meshesOf(object).map((mesh) => [mesh.material].flat().map(hex))).toEqual([['#E03030', '#2050D0'], ['#2050D0']])
	})

	it('draws a part painted all over in the one filament, and paint the project has no filament for in its own', async () => {
		const all = Object.fromEntries(Array.from({ length: BOX_TRIANGLES }, (_, i) => [i, '8']))
		const object = await load(bambuProject([{ volumes: [{ mesh: boxes([{ paint: all }]) }, { mesh: boxes([{ paint: { 0: '1C', 1: 'what' } }]) }] }]))
		expect(colours(object)).toEqual(['#2050D0', '#E03030'])
		expect(meshesOf(object)[0].geometry.groups).toEqual([])
	})

	it('shows everything when there is no part among the volumes', async () => {
		const object = await load(bambuProject([{ volumes: [{ mesh: box, subtype: 'modifier_part' }, { mesh: block, subtype: 'support_blocker' }] }]))
		expect(meshesOf(object)).toHaveLength(2)
	})

	it('leaves the helpers out of a project without its filament colours', async () => {
		const object = await load(bambuProject([{ volumes: [{ mesh: box }, { mesh: block, subtype: 'modifier_part' }] }], { colours: null }))
		expect(colours(object)).toEqual(['#FFFFFF'])
	})

	it('keeps the colours a part has by the 3MF standard', async () => {
		const object = await load(bambuProject([{
			volumes: [
				{ mesh: box, resources: '<basematerials id="50"><base name="Green" displaycolor="#00FF00"/></basematerials>', attributes: ' pid="50" pindex="0"' },
				{ mesh: box, settings: { extruder: 2 } },
			],
		}]))
		expect(colours(object)).toEqual(['#00FF00', '#2050D0'])
	})

	it('lifts a filament too dark to show its shape, and no other', async () => {
		const volumes = [1, 2, 3, 4].map((extruder) => ({ mesh: box, settings: { extruder } }))
		const object = await load(bambuProject([{ volumes }], { colours: ['#000000', '#161620', '#0A2989', '#FFFFFF'] }))
		const [black, tinted, ...others] = colours(object)
		expect(black).toBe('#5A5A5A')
		expect(parseInt(tinted.slice(5), 16) - parseInt(tinted.slice(1, 3), 16)).toBe(0x20 - 0x16)
		expect(others).toEqual(['#0A2989', '#FFFFFF'])
	})

	it('keeps dark filaments apart, the lighter one lighter', async () => {
		const greys = ['#000000', '#2B2B2B', '#3F3F3F', '#545454', '#7F7F7F', '#808080']
		const object = await load(bambuProject([{ volumes: greys.map((_, i) => ({ mesh: box, settings: { extruder: i + 1 } })) }], { colours: greys }))
		const drawn = colours(object).map((colour) => parseInt(colour.slice(1, 3), 16))
		// Black and dark grey are the pair to tell apart, the last two next to the same
		expect(drawn[3] - drawn[0]).toBeGreaterThanOrEqual(24)
		expect(drawn[1] - drawn[0]).toBeGreaterThanOrEqual(12)
		expect(drawn[3]).toBeGreaterThan(drawn[2])
		expect(drawn[2]).toBeGreaterThan(drawn[1])
		expect(drawn[4]).toBeLessThanOrEqual(drawn[5])
		expect(drawn[5]).toBe(0x80)

		const painted = await load(bambuProject([{ volumes: [{ mesh: boxes([{ paint: { 2: '8', 3: '8' } }]) }] }], { colours: ['#000000', '#545454'] }))
		const [own, top] = meshesOf(painted)[0].material.map(hex)
		expect(own).toBe('#5A5A5A')
		expect(top).toBe(colours(object)[3])
	})

	it.each([
		['escaped characters', '3D/Objects/Nuts & "Bolts"_1.model', '/3D/Objects/Nuts &amp; &quot;Bolts&quot;_1.model'],
		['an apostrophe', '3D/Objects/John\'s cube_1.model', '/3D/Objects/John&apos;s cube_1.model'],
		['characters by number', '3D/Objects/John\'s né_1.model', '/3D/Objects/John&#39;s n&#xE9;_1.model'],
		['an escaped entity, unescaped once', '3D/Objects/a &lt; b_1.model', '/3D/Objects/a &amp;lt; b_1.model'],
		['percent-encoding', '3D/Objects/My cube_1.model', '/3D/Objects/My%20cube_1.model'],
		['a percent sign that encodes nothing', '3D/Objects/100% cube_1.model', '/3D/Objects/100% cube_1.model'],
	])('finds the model part of an object whose path has %s', async (_, file, path) => {
		const object = await load(bambuProject([{ file, path, volumes: [{ mesh: box }, { mesh: block, subtype: 'modifier_part' }] }]))
		expect(colours(object)).toEqual(['#E03030'])
	})

	it('does not count what is in a comment', async () => {
		const whole = '3D/3dmodel.model'
		const text = strFromU8(unzipSync(bambuProject([{ volumes: [{ mesh: box }, { mesh: block, subtype: 'modifier_part' }] }]))[whole])
		const object = await load(bambuProject([{ volumes: [{ mesh: box }, { mesh: block, subtype: 'modifier_part' }] }], {
			files: { [whole]: text.replace('<build>', '<!-- <object id="3"> --><build><!-- was\n<item objectid="1"/> -->') },
		}))
		expect(colours(object)).toEqual(['#E03030'])
	})

	it.each([
		['settings that are not XML', { 'Metadata/model_settings.config': '<config><object id="' }, ['#E03030', '#E03030']],
		['project settings that are not JSON', { 'Metadata/project_settings.config': '{"filament_colour": [' }, ['#FFFFFF']],
		['colours that are none', { 'Metadata/project_settings.config': '{"filament_colour": ["red", 7, null]}' }, ['#FFFFFF']],
		['colours that are no list', { 'Metadata/project_settings.config': 'null' }, ['#FFFFFF']],
	])('opens one with %s', async (_, files, expected) => {
		const object = await load(bambuProject([{ volumes: [{ mesh: box }, { mesh: block, subtype: 'modifier_part' }] }], { files }))
		expect(colours(object)).toEqual(expected)
	})
})

describe('a PrusaSlicer project', () => {
	const last = BOX_TRIANGLES - 1
	const volumes = (...list) => list.map((settings, i) => ({ first: i * BOX_TRIANGLES, last: i * BOX_TRIANGLES + last, settings }))

	it('divides an object\'s mesh into its volumes, each in its filament, without the helpers', async () => {
		const object = await load(prusaProject([{
			settings: { name: 'Badge', extruder: 2 },
			boxes: [{}, { at: [-10, -10, -10], size: 30 }, { at: [10, 0, 0] }, { at: [-10, -10, -10], size: 30 }],
			volumes: volumes(
				{ name: 'Body', volume_type: 'ModelPart' },
				{ name: 'Infill', volume_type: 'ParameterModifier' },
				{ name: 'Text', volume_type: 'ModelPart', extruder: 3 },
				{ name: 'Old modifier', modifier: 1 },
			),
		}]))
		const meshes = meshesOf(object)
		expect(meshes.map((mesh) => mesh.name)).toEqual(['Body', 'Text'])
		expect(colours(object)).toEqual(['#DB5182', '#3EC0FF'])
		expect(sizeOf(object)).toEqual([20, 10, 10])
		for (const mesh of meshes) {
			expect(mesh.geometry.getAttribute('position').count).toBe(8)
			expect(computeMeshStats(mesh)).toMatchObject({ watertight: true, surfaceArea: 600 })
			expect(computeMeshStats(mesh).volume).toBeCloseTo(1000, 6)
		}
	})

	it('draws the painted faces of each volume', async () => {
		const object = await load(prusaProject([{
			boxes: [{ paint: { 0: '8' } }, { at: [-10, -10, -10], size: 30, paint: { 1: '8' } }, { at: [10, 0, 0], paint: { 2: '0C', 5: '441' } }],
			volumes: volumes({ volume_type: 'ModelPart' }, { volume_type: 'ParameterModifier' }, { volume_type: 'ModelPart', extruder: 2 }),
		}]))
		expect(meshesOf(object).map((mesh) => mesh.material.map(hex))).toEqual([['#FF8000', '#DB5182'], ['#DB5182', '#FF8000', '#3EC0FF']])
		const text = meshesOf(object)[1]
		// The triangle with the paint of filament 3 is the top's
		text.geometry.computeBoundingBox()
		expect(text.geometry.boundingBox.min.x).toBe(10)
		const top = text.geometry.groups[2]
		expect(top.count).toBe(3)
		for (let i = top.start; i < top.start + top.count; i++) {
			expect(text.geometry.getAttribute('position').getZ(text.geometry.index.getX(i))).toBe(10)
		}
	})

	it('prefers the colour set for the extruder to the filament\'s', async () => {
		const object = await load(prusaProject([
			{ boxes: [{}], volumes: volumes({ volume_type: 'ModelPart' }) },
			{ settings: { extruder: 2 }, boxes: [{}], volumes: volumes({ volume_type: 'ModelPart' }) },
		], { config: '; extruder_colour = "";#112299\n; filament_colour = #FF8000;#DB5182' }))
		expect(colours(object)).toEqual(['#FF8000', '#112299'])
	})

	it('shows everything when there is no part among the volumes', async () => {
		const object = await load(prusaProject([{ boxes: [{}, {}], volumes: volumes({ volume_type: 'SupportBlocker' }, { volume_type: 'NegativeVolume' }) }]))
		expect(meshesOf(object).reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0)).toBe(2 * BOX_TRIANGLES)
	})

	it('draws the triangles no volume has, and leaves an object whose volumes make no sense whole', async () => {
		const object = await load(prusaProject([
			{ settings: { extruder: 2 }, boxes: [{}, { at: [10, 0, 0] }], volumes: volumes({ volume_type: 'ModelPart', extruder: 1 }) },
			{ boxes: [{}], volumes: [{ first: 0, last: 400, settings: { volume_type: 'ParameterModifier' } }] },
		]))
		expect(colours(object)).toEqual(['#FF8000', '#DB5182', '#FF8000'])
		expect(sizeOf(object)).toEqual([50, 10, 10])
	})

	it('keeps the colours an object has by the 3MF standard', async () => {
		const object = await load(prusaProject([{
			resources: '<basematerials id="50"><base name="Green" displaycolor="#00FF00"/></basematerials>',
			attributes: ' pid="50" pindex="0"',
			boxes: [{}],
			volumes: volumes({ volume_type: 'ModelPart' }),
		}]))
		expect(colours(object)).toEqual(['#00FF00'])
	})
})

it('leaves other 3MF files as they were', async () => {
	expect(colours(await load(threeMF('millimeter')))).toEqual(['#FFFFFF'])
	// "other" is a kind of object the standard allows for anything; only the slicer says helper
	const other = bambuProject([{ volumes: [{ mesh: box }, { mesh: box, subtype: 'modifier_part' }] }], {
		files: { 'Metadata/model_settings.config': null, 'Metadata/project_settings.config': null },
	})
	expect(colours(await load(other))).toEqual(['#FFFFFF', '#FFFFFF'])
})
