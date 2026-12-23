import { Matrix4, Quaternion, Vector3 } from 'three'
import { CONTAINER_TYPES, childElements, firstElement, propertyValue, readPlacement } from './freecadXml.js'

/**
 * @param {Element} object - An `<Object>` of Document.xml
 * @param {string} [name] - Which placement: its own unless another is named
 * @return {Matrix4} The placement it saves; an identity when it saves none
 */
export function placementMatrix(object, name = 'Placement') {
	const value = propertyValue(object, name)
	const placement = value?.nodeName === 'PropertyPlacement' ? readPlacement(value)?.placement : null
	const matrix = new Matrix4()
	if (placement) {
		const axis = new Vector3(...placement.axis)
		const turn = new Quaternion()
		if (axis.lengthSq() > 0) {
			turn.setFromAxisAngle(axis.normalize(), placement.angle)
		}
		matrix.compose(new Vector3(...placement.position), turn, new Vector3(1, 1, 1))
	}
	return matrix
}

/**
 * Where a FreeCAD document's containers put the shapes in them.
 *
 * A `.brp` holds a shape with the object's own Placement applied, and nothing of what the
 * object is in: an App::Part, a Body or an assembly moves its members on screen only. So
 * the Placements of every container above an object, the outermost first, place its shape.
 * A plain group places nothing of its own and passes on what holds it.
 *
 * @param {?Document} doc - Document.xml
 * @return {{above: (name: string) => Matrix4, ofFile: (file: string) => ?Matrix4}} The
 *   placement of the containers above an object; and the same for the object a shape file
 *   belongs to, null when no object names the file
 */
export function containerPlacements(doc) {
	const types = new Map()
	for (const list of doc?.getElementsByTagName('Objects') ?? []) {
		for (const object of childElements(list, 'Object')) {
			types.set(object.getAttribute('name'), object.getAttribute('type'))
		}
	}
	const objects = new Map()
	const containerOf = new Map()
	const groupOf = new Map()
	const ownerOf = new Map()
	for (const data of doc?.getElementsByTagName('ObjectData') ?? []) {
		for (const object of childElements(data, 'Object')) {
			const name = object.getAttribute('name')
			objects.set(name, object)
			const holds = CONTAINER_TYPES.has(types.get(name)) ? containerOf : groupOf
			const links = propertyValue(object, 'Group')
			for (const link of links ? childElements(links, 'Link') : []) {
				const member = link.getAttribute('value')
				if (member && member !== name && !holds.has(member)) {
					holds.set(member, name)
				}
			}
			for (const properties of childElements(object, 'Properties')) {
				for (const property of childElements(properties, 'Property')) {
					const part = firstElement(property)
					const file = part?.nodeName === 'Part' ? part.getAttribute('file') : null
					if (file && !ownerOf.has(file)) {
						ownerOf.set(file, name)
					}
				}
			}
		}
	}

	const above = (name) => {
		const matrix = new Matrix4()
		// A crafted document may link containers in a circle
		const seen = new Set([name])
		for (let at = name; ;) {
			// An object in a group that is itself in an App::Part may be listed by both
			const container = containerOf.get(at)
			at = container ?? groupOf.get(at)
			if (at === undefined || seen.has(at)) {
				return matrix
			}
			seen.add(at)
			if (container !== undefined && objects.has(container)) {
				matrix.premultiply(placementMatrix(objects.get(container)))
			}
		}
	}

	return {
		above,
		ofFile: (file) => (ownerOf.has(file) ? above(ownerOf.get(file)) : null),
	}
}
