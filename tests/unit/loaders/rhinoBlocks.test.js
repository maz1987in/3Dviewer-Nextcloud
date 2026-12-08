/**
 * A Rhino block instance keeps its own attributes. Rhino3dmLoader builds each instance as a
 * bare Object3D, so its layer, name and whether its layer is shown were lost and Layers
 * counted a block's objects under their definition's layers. keepInstanceAttributes() gives
 * the instances the loader built their attributes back, matched in the order the loader
 * places them, and changes nothing when that order does not hold. Run here against the
 * loader's own _createGeometry, fed what its worker sends.
 */
import { Object3D } from 'three'
import { Rhino3dmLoader } from 'three/examples/jsm/loaders/3DMLoader.js'
import { keepInstanceAttributes } from '../../../src/loaders/rhinoBlocks.js'
import { rhinoLayersOf } from '../../../src/utils/partsTree.js'

const LAYERS = [
	{ name: 'Default', fullPath: 'Default', visible: true, index: 0 },
	{ name: 'Furniture', fullPath: 'Furniture', visible: true, index: 1 },
	{ name: 'Stored', fullPath: 'Stored', visible: false, index: 2 },
]

const material = { name: 'ObjectMaterialSource_MaterialFromObject' }

/**
 * @param {string} id - The object's id
 * @return {object} A one-triangle mesh on Default, inside a block definition
 */
function definitionMesh(id) {
	return {
		objectType: 'Mesh',
		geometry: { format: 'buffers', position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]) },
		attributes: { id, layerIndex: 0, materialSource: material, materialIndex: -1, isInstanceDefinitionObject: true },
	}
}

/**
 * @param {string} id - The definition's id
 * @param {string[]} objectIds - The objects in it
 * @return {object} A block definition
 */
function definition(id, objectIds) {
	return { objectType: 'InstanceDefinition', geometry: null, attributes: { id, objectIds } }
}

/**
 * @param {string} id - The instance's id
 * @param {string} of - Its definition's id
 * @param {number} layerIndex - Its layer
 * @param {number} x - Where it is placed
 * @param {string} [name] - Its name
 * @return {object} A block instance
 */
function instance(id, of, layerIndex, x, name = '') {
	const xform = [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
	return {
		objectType: 'InstanceReference',
		geometry: { parentIdefId: of, xform: { array: xform } },
		attributes: { id, name, layerIndex, materialSource: material, materialIndex: -1 },
	}
}

/**
 * @param {object[]} objects - What the worker sends
 * @return {object} The rest of the worker's message, around them
 */
function message(objects) {
	return { objects, layers: LAYERS, materials: [], views: [], namedViews: [], groups: [], strings: [], settings: {}, renderSettings: {} }
}

const BLOCKS = [
	definitionMesh('m-chair'),
	definitionMesh('m-crate'),
	instance('i-chair-1', 'd-chair', 1, 2, 'Chair by the window'),
	instance('i-crate', 'd-crate', 2, 9),
	instance('i-orphan', 'd-missing', 1, 7),
	instance('i-chair-2', 'd-chair', 1, 4),
	definition('d-chair', ['m-chair']),
	definition('d-crate', ['m-crate']),
]

/**
 * @param {object} data - The worker's message
 * @return {Object3D} The model the loader builds from it
 */
function build(data) {
	return new Rhino3dmLoader()._createGeometry(data)
}

test('each block instance gets its own attributes, type, name and its layer\'s visibility', () => {
	const data = message(BLOCKS)
	const model = build(data)

	expect(keepInstanceAttributes(model, data)).toBe(true)

	const placed = model.children.filter((node) => node.userData.objectType === 'InstanceReference')
	expect(placed.map((node) => node.userData.attributes.id)).toEqual(['i-chair-1', 'i-chair-2', 'i-crate'])
	expect(placed.map((node) => node.position.x)).toEqual([2, 4, 9])
	expect(placed.map((node) => node.name)).toEqual(['Chair by the window', '', ''])
	expect(placed.map((node) => node.visible)).toEqual([true, true, false])
	// What is inside a block keeps its own attributes
	expect(placed[0].children[0].userData.attributes.id).toBe('m-chair')
})

test('Layers lists each block once, under its own layer', () => {
	const data = message(BLOCKS)
	const model = build(data)
	keepInstanceAttributes(model, data)

	const layers = rhinoLayersOf(model)
	expect(layers.map(({ label, nodes }) => [label, nodes.length])).toEqual([['Furniture', 2], ['Stored', 1]])
})

test('a block with nothing the loader draws is left as the loader built it', () => {
	// A block of text or of other blocks: the worker drops text, and the loader does not
	// put a nested block's objects inside the block
	const data = message([
		definitionMesh('m-chair'),
		instance('i-chair', 'd-chair', 1, 2),
		instance('i-tag', 'd-tag', 1, 4),
		definition('d-chair', ['m-chair']),
		definition('d-tag', ['text-not-sent']),
	])
	const model = build(data)

	expect(keepInstanceAttributes(model, data)).toBe(true)
	expect(rhinoLayersOf(model).map(({ label, nodes }) => [label, nodes.length])).toEqual([['Furniture', 1]])
})

test('instances placed in another order are left as they were, even where they stand alike', () => {
	const data = message([
		definitionMesh('m-chair'),
		definitionMesh('m-crate'),
		instance('i-chair', 'd-chair', 1, 0),
		instance('i-crate', 'd-crate', 2, 0),
		definition('d-chair', ['m-chair']),
		definition('d-crate', ['m-crate']),
	])
	const model = build(data)
	// The same two instances, at the same spot, in the other order
	const [chair, crate] = model.children.slice(-2)
	model.remove(chair, crate)
	model.add(crate, chair)

	expect(keepInstanceAttributes(model, data)).toBe(false)
	expect(model.children.filter((node) => node.userData.objectType === 'InstanceReference')).toEqual([])
})

test('a block turned and scaled is matched by its whole transform', () => {
	const turned = instance('i-turned', 'd-chair', 1, 3)
	turned.geometry.xform.array = [0, -2, 0, 3, 2, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 1]
	const data = message([definitionMesh('m-chair'), turned, definition('d-chair', ['m-chair'])])
	const model = build(data)

	expect(keepInstanceAttributes(model, data)).toBe(true)
	expect(model.children.at(-1).userData.attributes.id).toBe('i-turned')
})

test('a model the loader built otherwise is left as it was', () => {
	const data = message(BLOCKS)
	const model = build(data)
	model.add(new Object3D())

	expect(keepInstanceAttributes(model, data)).toBe(false)
	expect(model.children.filter((node) => node.userData.objectType === 'InstanceReference')).toEqual([])
	expect(model.children.every((node) => node.visible)).toBe(true)
})

test('a model without blocks is left as it was', () => {
	const data = message([{ ...definitionMesh('m-free'), attributes: { ...definitionMesh('m-free').attributes, isInstanceDefinitionObject: false } }])
	const model = build(data)

	expect(keepInstanceAttributes(model, data)).toBe(true)
	expect(model.children).toHaveLength(1)
	expect(model.children[0].userData.objectType).toBe('Mesh')
})
