import { Matrix4, Quaternion, Vector3 } from 'three'
import { CONTAINER_TYPES, membersOf, propertyValue, readPlacement } from './freecadXml.js'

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
 * @param {ReturnType<import('./freecadXml.js').documentObjects>} document - Document.xml's objects
 * @return {{above: (name: string) => Matrix4, ofFile: (file: string) => ?Matrix4}} The
 *   placement of the containers above an object; and the same for the object a shape file
 *   belongs to, null when no object names the file
 */
export function containerPlacements({ types, objects, ownerOf }) {
	const containerOf = new Map()
	const groupOf = new Map()
	for (const [name, object] of objects) {
		const holds = CONTAINER_TYPES.has(types.get(name)) ? containerOf : groupOf
		for (const member of membersOf(object)) {
			if (member !== name && !holds.has(member)) {
				holds.set(member, name)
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
			if (container !== undefined) {
				matrix.premultiply(placementMatrix(objects.get(container)))
			}
		}
	}

	return {
		above,
		ofFile: (file) => (ownerOf.has(file) ? above(ownerOf.get(file)) : null),
	}
}
