import { Matrix4 } from 'three'

/**
 * Gives the block instances Rhino3dmLoader built the attributes it left behind.
 *
 * The loader builds each block instance as a bare Object3D, so the instance's layer, name
 * and whether that layer is shown never reach the model, and Parts' Layers counts a
 * block's objects under the layers inside its definition. The loader adds the instances
 * last: for each InstanceDefinition in the worker's objects, each InstanceReference that
 * places it. They are matched up in that order, and only after each is checked to be a
 * bare Object3D placed where its reference says, holding only objects of its definition;
 * if any is not, nothing is changed. An instance with nothing in it (a block of text, which
 * the worker drops, or of other blocks, which the loader does not put inside it) draws
 * nothing and is left as the loader built it, so Parts does not count it.
 *
 * @param {import('three').Object3D} object - What Rhino3dmLoader's _createGeometry returned
 * @param {object} data - The worker's message it was built from
 * @return {boolean} False when the instances could not be matched and nothing was changed
 */
export function keepInstanceAttributes(object, data) {
	const objects = Array.isArray(data?.objects) ? data.objects : []
	const references = objects.filter((obj) => obj.objectType === 'InstanceReference')
	const placed = []
	for (const definition of objects) {
		if (definition.objectType !== 'InstanceDefinition') {
			continue
		}
		for (const reference of references) {
			if (reference.geometry?.parentIdefId === definition.attributes?.id) {
				placed.push({ reference, inside: new Set(definition.attributes?.objectIds ?? []) })
			}
		}
	}
	if (placed.length === 0) {
		return true
	}

	const built = object.children.slice(-placed.length)
	const matches = built.length === placed.length && built.every((node, i) => {
		const { reference, inside } = placed[i]
		const xform = reference.geometry.xform?.array
		return node.type === 'Object3D'
			&& node.userData.attributes === undefined
			&& xform?.length === 16
			&& new Matrix4().set(...xform).equals(node.matrix)
			&& node.children.every((child) => inside.has(child.userData.attributes?.id))
	})
	if (!matches) {
		return false
	}

	const layers = Array.isArray(data.layers) ? data.layers : []
	built.forEach((node, i) => {
		if (node.children.length === 0) {
			return
		}
		const { attributes } = placed[i].reference
		node.userData.attributes = attributes
		node.userData.objectType = 'InstanceReference'
		if (attributes?.name) {
			node.name = attributes.name
		}
		const layer = layers[attributes?.layerIndex]
		node.visible = layer ? layer.visible : true
	})
	return true
}
