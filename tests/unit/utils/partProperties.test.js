/**
 * What the Parts panel shows about a chosen part of a glTF, Rhino 3DM, dotbim or FreeCAD
 * model: a few facts and groups of properties, all as text, from what the loaders kept.
 */
import * as THREE from 'three'
import { partPropertiesOf } from '../../../src/utils/partProperties.js'
import { setFileProperties } from '../../../src/utils/fileProperties.js'

/** A row standing for these nodes, outermost first */
const row = (...chain) => ({ chain })

const set = (result, name) => result.sets.find((entry) => entry.name === name)

describe('glTF extras', () => {
	it('lists a node\'s extras as custom properties, and its mesh\'s apart', () => {
		const bolt = new THREE.Mesh()
		setFileProperties(bolt, { kind: 'gltf', node: { partNumber: 'B-12', torque: 4.5, locked: true }, mesh: { material: 'steel' } })

		const result = partPropertiesOf(row(bolt))

		expect(result.facts).toEqual([])
		expect(result.sets.map((entry) => entry.name)).toEqual(['Custom properties', 'Mesh custom properties'])
		expect(set(result, 'Custom properties').properties).toEqual([
			{ name: 'partNumber', value: 'B-12' },
			{ name: 'torque', value: '4.5' },
			{ name: 'locked', value: 'Yes' },
		])
		expect(set(result, 'Mesh custom properties').properties).toEqual([{ name: 'material', value: 'steel' }])
	})

	it('makes an object value a group of its own, joins a list and writes anything deeper as JSON', () => {
		const node = new THREE.Group()
		setFileProperties(node, {
			kind: 'gltf',
			node: {
				sizes: [1, 2.5, 'M8'],
				supplier: { name: 'Acme', address: { city: 'Oslo' }, codes: [{ a: 1 }] },
				weight: 1 / 3,
			},
			mesh: null,
		})

		const result = partPropertiesOf(row(node))

		expect(set(result, 'Custom properties').properties).toEqual([
			{ name: 'sizes', value: '1, 2.5, M8' },
			{ name: 'weight', value: '0.333333' },
		])
		expect(set(result, 'supplier').properties).toEqual([
			{ name: 'name', value: 'Acme' },
			{ name: 'address', value: '{"city":"Oslo"}' },
			{ name: 'codes', value: '[{"a":1}]' },
		])
	})

	it('shows a whole number as it is, however long', () => {
		const node = new THREE.Group()
		setFileProperties(node, { kind: 'gltf', node: { partId: 1234567890, list: [9876543210, 1.23456789] }, mesh: null })

		expect(partPropertiesOf(row(node)).sets[0].properties).toEqual([
			{ name: 'partId', value: '1234567890' },
			{ name: 'list', value: '9876543210, 1.23457' },
		])
	})

	it('leaves out empty values', () => {
		const node = new THREE.Group()
		setFileProperties(node, { kind: 'gltf', node: { a: null, b: '', c: [], d: 'kept', e: {} }, mesh: null })

		expect(partPropertiesOf(row(node)).sets).toEqual([{ name: 'Custom properties', properties: [{ name: 'd', value: 'kept' }] }])
	})

	it('cuts long values and stops at 200 properties', () => {
		const node = new THREE.Group()
		const many = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`p${i}`, i]))
		setFileProperties(node, {
			kind: 'gltf',
			node: { long: 'x'.repeat(2000), huge: Array.from({ length: 10000 }, (_, i) => i), ...many },
			mesh: Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`m${i}`, i])),
		})

		const result = partPropertiesOf(row(node))
		const properties = result.sets.flatMap((entry) => entry.properties)

		expect(properties).toHaveLength(200)
		expect(properties[0].value).toHaveLength(500)
		expect(properties[0].value.endsWith('…')).toBe(true)
		expect(properties[1].value.length).toBeLessThanOrEqual(500)
	})
})

describe('Rhino 3DM', () => {
	const rhinoFile = (attributes, layers = [{ name: 'Default' }, { name: 'Walls', fullPath: 'Level 1::Walls' }]) => {
		const root = new THREE.Object3D()
		root.userData = { objectType: 'File3dm', layers }
		const mesh = new THREE.Mesh()
		mesh.userData = { objectType: 'Brep', attributes }
		root.add(mesh)
		return mesh
	}

	it('shows the type, the layer\'s full path, the hyperlink and both kinds of user text', () => {
		const mesh = rhinoFile({
			layerIndex: 1,
			url: 'https://example.com/part',
			userStrings: [['Part', 'A1'], ['Finish', 'Matte']],
			geometry: { userStrings: [['Mass', '2 kg']] },
		})

		const result = partPropertiesOf(row(mesh))

		expect(result.facts).toEqual([
			{ name: 'Type', value: 'Brep' },
			{ name: 'Layer', value: 'Level 1::Walls' },
			{ name: 'Hyperlink', value: 'https://example.com/part' },
		])
		expect(result.sets).toEqual([
			{ name: 'User text', properties: [{ name: 'Part', value: 'A1' }, { name: 'Finish', value: 'Matte' }] },
			{ name: 'Geometry user text', properties: [{ name: 'Mass', value: '2 kg' }] },
		])
	})

	it('has no layer for an index out of range, or a file with no layer table', () => {
		expect(partPropertiesOf(row(rhinoFile({ layerIndex: 7 }))).facts).toEqual([{ name: 'Type', value: 'Brep' }])
		expect(partPropertiesOf(row(rhinoFile({ layerIndex: 1 }, null))).facts).toEqual([{ name: 'Type', value: 'Brep' }])
	})

	it('describes a block by its instance, not the one object inside it', () => {
		const mesh = rhinoFile({ layerIndex: 0, userStrings: [['Part', 'seat']] })
		const block = new THREE.Object3D()
		block.userData = { objectType: 'InstanceReference', attributes: { layerIndex: 1, userStrings: [['Asset', 'C-12']] } }
		mesh.parent.add(block)
		block.add(mesh)

		const result = partPropertiesOf(row(block, mesh))
		expect(result.facts).toEqual([{ name: 'Type', value: 'InstanceReference' }, { name: 'Layer', value: 'Level 1::Walls' }])
		expect(result.sets).toEqual([{ name: 'User text', properties: [{ name: 'Asset', value: 'C-12' }] }])
	})

	it('names a layer without a full path by its name', () => {
		const result = partPropertiesOf(row(rhinoFile({ layerIndex: 0 })))
		expect(result.facts).toContainEqual({ name: 'Layer', value: 'Default' })
	})
})

describe('dotbim', () => {
	it('shows the element\'s type and GUID, and its info', () => {
		const mesh = new THREE.Mesh()
		mesh.userData.dotbim = { type: 'Plate', guid: '76e051c5', info: { Name: 'P1', Thickness: 12 } }

		const result = partPropertiesOf(row(mesh))

		expect(result.facts).toEqual([{ name: 'Type', value: 'Plate' }, { name: 'GUID', value: '76e051c5', mono: true }])
		expect(result.sets).toEqual([{ name: 'Info', properties: [{ name: 'Name', value: 'P1' }, { name: 'Thickness', value: '12' }] }])
	})
})

describe('STEP', () => {
	it('shows the product\'s number, description and revision, and its attributes', () => {
		const mesh = new THREE.Mesh()
		setFileProperties(mesh, {
			kind: 'step',
			id: 'B-12',
			description: 'M6 bolt',
			revision: 'C',
			groups: [
				{ name: 'user defined attributes', properties: [{ name: 'Material', value: 'Steel 8.8' }, { name: 'Quantity', value: 4 }, { name: 'Coated', value: true }] },
				{ name: '', properties: [{ name: 'Finish', value: 'Anodised' }] },
			],
		})

		const result = partPropertiesOf(row(mesh))

		expect(result.facts).toEqual([
			{ name: 'Part number', value: 'B-12' },
			{ name: 'Description', value: 'M6 bolt' },
			{ name: 'Revision', value: 'C' },
		])
		expect(result.sets).toEqual([
			{ name: 'user defined attributes', properties: [{ name: 'Material', value: 'Steel 8.8' }, { name: 'Quantity', value: '4' }, { name: 'Coated', value: 'Yes' }] },
			{ name: 'Properties', properties: [{ name: 'Finish', value: 'Anodised' }] },
		])
	})

	it('writes a measure as its number and its unit', () => {
		const mesh = new THREE.Mesh()
		const measures = [
			{ name: 'Mass', value: { number: 2.5, unit: 'kg' } },
			{ name: 'Density', value: { number: 7850, unit: 'kg/m³' } },
			{ name: 'Volume', value: { number: 1 / 3, unit: 'm³' } },
			{ name: 'Angle', value: { number: 30, unit: '°' } },
			{ name: 'Arc', value: { number: 5, unit: '′' } },
			{ name: 'Temperature', value: { number: 20, unit: '°C' } },
		]
		setFileProperties(mesh, { kind: 'step', id: 'B-12', description: '', revision: '', groups: [{ name: 'user defined attributes', properties: measures }] })

		expect(partPropertiesOf(row(mesh)).sets[0].properties.map((property) => property.value))
			.toEqual(['2.5 kg', '7850 kg/m³', '0.333333 m³', '30°', '5′', '20 °C'])
	})

	it('leaves out what the product does not have', () => {
		const mesh = new THREE.Mesh()
		setFileProperties(mesh, { kind: 'step', id: 'P-1', description: '', revision: '', groups: [] })
		expect(partPropertiesOf(row(mesh))).toEqual({ facts: [{ name: 'Part number', value: 'P-1' }], sets: [] })
	})
})

describe('FreeCAD', () => {
	const freecad = (groups, extra = {}) => {
		const group = new THREE.Group()
		setFileProperties(group, { kind: 'freecad', type: 'Part::Box', description: '', groups, ...extra })
		return group
	}

	it('shows the type and description, and each value with its unit', () => {
		const group = freecad([{
			name: null,
			properties: [
				{ name: 'Length', value: { number: 40, unit: 'mm' } },
				{ name: 'Angle', value: { number: 30, unit: '°' } },
				{ name: 'Refine', value: { bool: false } },
				{ name: 'Count', value: { number: 3 } },
				{ name: 'Tip', value: { text: 'Pocket' } },
				{ name: 'Tags', value: { list: ['a', 'b'] } },
				{ name: 'Direction', value: { vector: [0, 0, 1] } },
				{ name: 'Offset', value: { vector: [1, 2.5, 0], unit: 'mm' } },
			],
		}], { description: 'Main bracket' })

		const result = partPropertiesOf(row(group))

		expect(result.facts).toEqual([{ name: 'Type', value: 'Part::Box' }, { name: 'Description', value: 'Main bracket' }])
		expect(result.sets).toEqual([{
			name: 'Properties',
			properties: [
				{ name: 'Length', value: '40 mm' },
				{ name: 'Angle', value: '30 °' },
				{ name: 'Refine', value: 'No' },
				{ name: 'Count', value: '3' },
				{ name: 'Tip', value: 'Pocket' },
				{ name: 'Tags', value: 'a, b' },
				{ name: 'Direction', value: '0, 0, 1' },
				{ name: 'Offset', value: '1, 2.5, 0 mm' },
			],
		}])
	})

	it('shows a placement as a position, and its turn in degrees when it has one', () => {
		const group = freecad([{
			name: null,
			properties: [
				{ name: 'Placement', value: { placement: { position: [10, 0, 5], angle: Math.PI / 2, axis: [0, 0, 1] } } },
				{ name: 'Still', value: { placement: { position: [10, 0, 5], angle: 0, axis: [0, 0, 1] } } },
			],
		}])

		expect(partPropertiesOf(row(group)).sets[0].properties).toEqual([
			{ name: 'Placement', value: '10, 0, 5 mm, turned 90° about 0, 0, 1' },
			{ name: 'Still', value: '10, 0, 5 mm' },
		])
	})

	it('keeps the properties a user added under their group\'s name, and leaves out an empty group', () => {
		const group = freecad([
			{ name: null, properties: [{ name: 'Length', value: { number: 40, unit: 'mm' } }] },
			{ name: 'Base', properties: [{ name: 'PartNumber', value: { text: 'BR-1' } }] },
			{ name: 'Empty', properties: [{ name: 'Blank', value: { text: '' } }] },
		])

		expect(partPropertiesOf(row(group)).sets.map((entry) => entry.name)).toEqual(['Properties', 'Base'])
	})
})

describe('which node of a row', () => {
	it('takes the innermost node of the row that has anything', () => {
		const outer = new THREE.Group()
		setFileProperties(outer, { kind: 'gltf', node: { level: 'outer' }, mesh: null })
		const inner = new THREE.Mesh()
		setFileProperties(inner, { kind: 'gltf', node: { level: 'inner' }, mesh: null })
		const plain = new THREE.Mesh()

		expect(partPropertiesOf(row(outer, inner)).sets[0].properties).toEqual([{ name: 'level', value: 'inner' }])
		expect(partPropertiesOf(row(outer, plain)).sets[0].properties).toEqual([{ name: 'level', value: 'outer' }])
	})

	it('has nothing for a part its file says nothing about', () => {
		expect(partPropertiesOf(row(new THREE.Mesh()))).toBeNull()
	})

	it('has nothing when everything the file says is empty', () => {
		const node = new THREE.Group()
		setFileProperties(node, { kind: 'gltf', node: { a: null }, mesh: null })
		expect(partPropertiesOf(row(node))).toBeNull()
	})
})
