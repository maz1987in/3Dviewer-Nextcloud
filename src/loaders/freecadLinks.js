import { Matrix4, Quaternion, Vector3 } from 'three'
import { placementMatrix } from './freecadPlacement.js'
import { CONTAINER_TYPES, childElements, membersOf, numbers, propertyValue } from './freecadXml.js'

/** A link, one element of an array of links, and a group of objects placed together; `Python` is what a script makes. */
const LINK = /^App::Link(Element|Group)?(Python)?$/

/** What one document's links may come to, however a crafted one links them to each other. */
const MAX_STEPS = 20000
const MAX_DEPTH = 32

/**
 * @param {Element} object - An `<Object>`
 * @param {string} name - Property name
 * @return {?string} The value it saves, or null
 */
const attributeOf = (object, name) => propertyValue(object, name)?.getAttribute('value') ?? null

/**
 * @param {Element} object - A link or a link group
 * @return {string[]} The objects it holds: a group's, or one for each link of an array
 */
function elementsOf(object) {
	const links = propertyValue(object, 'ElementList')
	return (links ? childElements(links, 'Link') : []).map((link) => link.getAttribute('value')).filter(Boolean)
}

/**
 * @param {Element} object - A link
 * @return {Matrix4} The scale it draws its target at
 */
function scaleMatrix(object) {
	const vector = propertyValue(object, 'ScaleVector')
	const factors = (vector && numbers(vector, ['valueX', 'valueY', 'valueZ'])) || [Number.parseFloat(attributeOf(object, 'Scale') ?? '1')]
	const [x, y = x, z = x] = factors.map((factor) => (Number.isFinite(factor) && factor !== 0 ? factor : 1))
	return new Matrix4().makeScale(x, y, z)
}

/**
 * The places and scales of an array's links, which FreeCAD saves in files of their own: a
 * count, then each as seven or three doubles.
 *
 * @param {Element} object - A link
 * @param {string} name - `PlacementList` or `ScaleList`
 * @param {number} size - Doubles in each
 * @param {Record<string, Uint8Array>} entries - The archive
 * @return {number[][]} Each; none when the file is not such a list
 */
function savedList(object, name, size, entries) {
	const bytes = entries[propertyValue(object, name)?.getAttribute('file')]
	if (!bytes || bytes.byteLength < 4) {
		return []
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const count = view.getUint32(0, true)
	if (4 + count * size * 8 > bytes.byteLength) {
		return []
	}
	const list = Array.from({ length: count }, (_, i) => Array.from({ length: size }, (__, j) => view.getFloat64(4 + 8 * (i * size + j), true)))
	return list.every((values) => values.every(Number.isFinite)) ? list : []
}

/**
 * The objects something else draws: a link group its members, and an array of links its
 * elements.
 *
 * @param {ReturnType<import('./freecadXml.js').documentObjects>} document - Document.xml's objects
 * @return {Set<string>} Their names
 */
function heldByLinks({ types, objects }) {
	const held = new Set()
	for (const [name, object] of objects) {
		if (LINK.test(types.get(name) ?? '')) {
			elementsOf(object).forEach((element) => held.add(element))
		}
	}
	return held
}

/**
 * What is not to be drawn on its own as well: what links hold, and all that is in it.
 *
 * @param {ReturnType<import('./freecadXml.js').documentObjects>} document - Document.xml's objects
 * @return {Set<string>} The objects' names
 */
export function drawnByLinks(document) {
	const drawn = heldByLinks(document)
	// A set gives what is added to it on the way too, each once
	for (const name of drawn) {
		membersOf(document.objects.get(name)).forEach((member) => drawn.add(member))
	}
	return drawn
}

/**
 * The parts a document's links draw.
 *
 * A link shows another object where the link is: its own shape, or for an App::Part, a Body
 * or a group what that shows of its members, whether or not the object itself is hidden. A
 * link's placement stands in for its target's own unless `LinkTransform` keeps both; since
 * a `.brp` has the target's own applied, it is taken off again.
 *
 * @param {ReturnType<import('./freecadXml.js').documentObjects>} document - Document.xml's objects
 * @param {object} shows - What FreeCAD shows of it
 * @param {(name: string) => boolean} shows.isDrawn - Whether an object is shown, by itself
 *   and everything it is in
 * @param {(name: string) => boolean} shows.isFlaggedShown - Whether its own flag has it shown
 * @param {(name: string) => boolean} shows.isTipModeBody - Whether it is a Body that draws
 *   its own shape
 * @param {(name: string) => Matrix4} above - Where the containers above an object put it
 * @param {Record<string, Uint8Array>} entries - The archive
 * @return {{links: Array<{label: string, parts: Array<{file: string, matrix: Matrix4}>}>, inOtherFiles: number}}
 *   Each shown link, with the shape files it draws and where; and how many parts are
 *   linked from other files, which are not there to draw
 */
export function linkedParts({ types, objects }, { isDrawn, isFlaggedShown, isTipModeBody }, above, entries) {
	const held = heldByLinks({ types, objects })
	const drawn = drawnByLinks({ types, objects })
	const isContainer = (name) => CONTAINER_TYPES.has(types.get(name))
	let steps = 0
	let inOtherFiles = 0

	const shapeOf = (name) => {
		const part = propertyValue(objects.get(name), 'Shape')
		return part?.nodeName === 'Part' ? part.getAttribute('file') : null
	}

	// What a container holds, through the plain groups in it, which may list it again
	const allMembers = (name, found = new Set(), seen = new Set([name])) => {
		for (const member of membersOf(objects.get(name))) {
			if (seen.has(member) || held.has(member) || !objects.has(member)) {
				continue
			}
			seen.add(member)
			if (isContainer(member) || LINK.test(types.get(member) ?? '') || shapeOf(member)) {
				found.add(member)
			} else {
				allMembers(member, found, seen)
			}
		}
		return found
	}

	/**
	 * @param {string} name - What to draw
	 * @param {Matrix4} matrix - Where what draws it is
	 * @param {boolean} placed - Whether its own placement counts
	 * @param {string[]} path - What it is drawn by, the outermost first
	 * @param {Array<{file: string, matrix: Matrix4}>} parts - Where the shapes it comes to go
	 */
	const draw = (name, matrix, placed, path, parts) => {
		const object = objects.get(name)
		if (!object || path.includes(name) || path.length > MAX_DEPTH || ++steps > MAX_STEPS) {
			return
		}
		const within = [...path, name]
		if (LINK.test(types.get(name) ?? '')) {
			drawLink(object, matrix, placed, within, parts)
			return
		}
		const own = placementMatrix(object)
		const before = parts.length
		if (isContainer(name) ? !isTipModeBody(name) : !shapeOf(name)) {
			const inside = placed && isContainer(name) ? matrix.clone().multiply(own) : matrix
			for (const member of allMembers(name)) {
				if (isFlaggedShown(member)) {
					draw(member, inside, true, within, parts)
				}
			}
		}
		// A Body that shows none of its features still has its own copy of the result
		const file = parts.length === before ? shapeOf(name) : null
		if (file) {
			parts.push({ file, matrix: placed ? matrix : matrix.clone().multiply(own.invert()) })
		}
	}

	function drawLink(object, matrix, placed, path, parts) {
		const at = matrix.clone()
		if (placed) {
			at.multiply(placementMatrix(object, propertyValue(object, 'LinkPlacement') ? 'LinkPlacement' : 'Placement'))
		}
		at.multiply(scaleMatrix(object))
		// One flag an element, those past its end shown
		const flags = attributeOf(object, 'VisibilityList') ?? ''
		const elements = elementsOf(object)
		if (elements.length > 0) {
			elements.forEach((element, i) => flags[i] !== '0' && draw(element, at, true, path, parts))
			return
		}
		const linked = propertyValue(object, 'LinkedObject')
		const target = linked?.getAttribute('name') || linked?.getAttribute('value')
		if (!target) {
			return
		}
		const keepsPlacement = attributeOf(object, 'LinkTransform') === 'true'
		const one = (where) => {
			if (linked.getAttribute('file')) {
				inOtherFiles++
			} else {
				draw(target, where, keepsPlacement, path, parts)
			}
		}
		const places = Number.parseInt(attributeOf(object, 'ElementCount'), 10) > 0 ? savedList(object, 'PlacementList', 7, entries) : []
		if (places.length === 0) {
			one(at)
			return
		}
		const scales = savedList(object, 'ScaleList', 3, entries)
		places.forEach(([x, y, z, ...turn], i) => {
			if (flags[i] !== '0' && steps <= MAX_STEPS) {
				const place = new Matrix4().compose(new Vector3(x, y, z), new Quaternion(...turn).normalize(), new Vector3(...(scales[i] ?? [1, 1, 1])))
				one(at.clone().multiply(place))
			}
		})
	}

	const links = []
	for (const [name, object] of objects) {
		if (!LINK.test(types.get(name) ?? '') || /Element/.test(types.get(name)) || drawn.has(name) || !isDrawn(name)) {
			continue
		}
		const parts = []
		draw(name, above(name), true, [], parts)
		if (parts.length > 0) {
			links.push({ label: attributeOf(object, 'Label') || name, parts })
		}
	}
	return { links, inOtherFiles }
}
