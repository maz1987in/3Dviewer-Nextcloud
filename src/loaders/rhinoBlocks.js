import { Matrix4, Object3D } from 'three'
import { isColouredByParent } from './rhinoColours.js'

/** What the blocks inside blocks may come to, since each level multiplies the next. */
const MAX_DEPTH = 32
const MAX_NESTED = 100000

/**
 * Puts a Rhino model's block instances in it, each holding copies of its definition's
 * objects and, inside it, the blocks its definition places.
 *
 * Rhino3dmLoader has a step of its own for this, which the app leaves nothing to do
 * (RhinoLoader): it built an instance as a bare Object3D, without its layer, name or
 * whether it is shown, and put a block placed inside another block on its own in the model,
 * once, instead of in each. Here an instance has its attributes and type, as every other
 * object of the file does.
 *
 * An instance with nothing to draw (a block of text, which the worker drops) is left out.
 *
 * @param {Object3D} root - The model, its other objects in it
 * @param {object} data - The worker's message it was built from
 * @param {Map<string, Object3D>} contents - The nodes made for the objects inside
 *   definitions, by object ID
 * @param {(node: Object3D, colour: object) => void} [colourByParent] - Gives a copy of an
 *   object the colour of the instance it is in, if it takes that
 * @return {boolean} False when a part of a crafted file's nesting was left out
 */
export function placeBlocks(root, data, contents, colourByParent = () => {}) {
	const objects = Array.isArray(data?.objects) ? data.objects : []
	const layers = Array.isArray(data?.layers) ? data.layers : []
	const definitions = objects.filter((object) => object.objectType === 'InstanceDefinition')
	const definitionOf = new Map(definitions.map((definition) => [definition.attributes?.id, definition]))
	const references = objects.filter((object) => object.objectType === 'InstanceReference')
	const nestedOf = new Map(references.filter(({ attributes }) => attributes?.isInstanceDefinitionObject).map((reference) => [reference.attributes.id, reference]))
	let nested = 0
	let whole = true

	/**
	 * @param {object} reference - A block instance
	 * @param {string[]} path - The definitions it is inside, the outermost first
	 * @param {object} [parentColour] - The colour of the instance it is in
	 * @return {?Object3D} Its node; null when it has nothing to draw
	 */
	const instanceOf = (reference, path, parentColour) => {
		const id = reference.geometry?.parentIdefId
		const xform = reference.geometry?.xform?.array
		if (!definitionOf.has(id) || xform?.length !== 16) {
			return null
		}
		if (path.includes(id) || path.length > MAX_DEPTH || (path.length > 0 && nested > MAX_NESTED)) {
			whole = false
			return null
		}
		// Counted by the block too: a crafted file may nest blocks that hold nothing
		nested += path.length > 0 ? 1 : 0
		const { attributes } = reference
		const colour = parentColour && isColouredByParent(attributes) ? parentColour : attributes?.drawColor
		const node = new Object3D()
		for (const objectId of definitionOf.get(id).attributes?.objectIds ?? []) {
			const inside = nestedOf.has(objectId)
				? instanceOf(nestedOf.get(objectId), [...path, id], colour)
				: contents.get(objectId)?.clone(true)
			if (inside) {
				if (colour) {
					colourByParent(inside, colour)
				}
				node.add(inside)
				nested += path.length > 0 ? 1 : 0
			}
		}
		if (node.children.length === 0) {
			return null
		}
		node.applyMatrix4(new Matrix4().set(...xform))
		node.userData.attributes = attributes
		node.userData.objectType = 'InstanceReference'
		if (attributes?.name) {
			node.name = attributes.name
		}
		const layer = layers[attributes?.layerIndex]
		node.visible = layer ? layer.visible : true
		return node
	}

	// In the order the loader placed them, which a view link's part numbers rely on: by
	// definition, then as the file lists the instances
	const placed = new Map(definitions.map((definition) => [definition.attributes?.id, []]))
	for (const reference of references) {
		if (!reference.attributes?.isInstanceDefinitionObject) {
			placed.get(reference.geometry?.parentIdefId)?.push(reference)
		}
	}
	for (const reference of [...placed.values()].flat()) {
		const node = instanceOf(reference, [])
		if (node) {
			root.add(node)
		}
	}
	return whole
}
