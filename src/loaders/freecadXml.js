/**
 * Reading FreeCAD's Document.xml and GuiDocument.xml: what fcstd.js and the modules beside
 * it need of an object's saved properties.
 *
 * Plain module: the thumbnail worker runs it with its own XML parser.
 */

/**
 * Containers that draw their members inside their own scene node, so hiding one hides
 * its whole subtree while each member keeps its own Visibility flag. Not
 * App::DocumentObjectGroup or a Draft layer: hiding those sets each member's flag, and a
 * member still flagged visible inside a hidden plain group is shown.
 */
export const CONTAINER_TYPES = new Set(['PartDesign::Body', 'App::Part', 'Assembly::AssemblyObject', 'Assembly::AssemblyLink'])

/**
 * @param {Element} parent - An element
 * @param {string} name - Tag name
 * @return {Element[]} Its child elements of that name, in order
 */
export function childElements(parent, name) {
	const found = []
	for (let node = parent?.firstChild; node; node = node.nextSibling) {
		if (node.nodeType === 1 && node.nodeName === name) {
			found.push(node)
		}
	}
	return found
}

/**
 * The value of one property an object or view provider saves, as
 * `<Properties><Property name="…"><Tag value="…"/></Property></Properties>`.
 *
 * @param {Element} owner - An `<Object>` or `<ViewProvider>`
 * @param {string} name - Property name
 * @return {?Element} The element inside the property, or null when it is not saved
 */
export function propertyValue(owner, name) {
	for (const properties of childElements(owner, 'Properties')) {
		for (const property of childElements(properties, 'Property')) {
			if (property.getAttribute('name') === name) {
				for (let node = property.firstChild; node; node = node.nextSibling) {
					if (node.nodeType === 1) {
						return node
					}
				}
				return null
			}
		}
	}
	return null
}

/**
 * @param {Element} element - An element
 * @return {?Element} Its first child element
 */
export function firstElement(element) {
	for (let node = element?.firstChild; node; node = node.nextSibling) {
		if (node.nodeType === 1) {
			return node
		}
	}
	return null
}

/**
 * @param {Element} element - An element
 * @param {string[]} names - Attributes holding numbers
 * @return {?number[]} Their values; null when one is not a number
 */
export function numbers(element, names) {
	const values = names.map((name) => Number.parseFloat(element.getAttribute(name)))
	return values.every(Number.isFinite) ? values : null
}

/**
 * @param {Element} value - A placement's `<PropertyPlacement>`
 * @return {?object} Its position, and its turn as an angle in radians about an axis
 */
export function readPlacement(value) {
	const position = numbers(value, ['Px', 'Py', 'Pz'])
	if (!position) {
		return null
	}
	const axisAngle = numbers(value, ['A', 'Ox', 'Oy', 'Oz'])
	if (axisAngle) {
		return { placement: { position, angle: axisAngle[0], axis: axisAngle.slice(1) } }
	}
	// Saved before the axis and angle were: the turn as a quaternion
	const q = numbers(value, ['Q0', 'Q1', 'Q2', 'Q3'])
	if (!q) {
		return { placement: { position, angle: 0, axis: [0, 0, 1] } }
	}
	const angle = 2 * Math.acos(Math.min(1, Math.max(-1, q[3])))
	const s = Math.sin(angle / 2)
	return { placement: { position, angle, axis: s > 1e-12 ? [q[0] / s, q[1] / s, q[2] / s] : [0, 0, 1] } }
}

/**
 * @param {?Document} doc - Document.xml
 * @return {{types: Map<string, string>, objects: Map<string, Element>, ownerOf: Map<string, string>}}
 *   Each object's type and its `<Object>` of properties, by name; and the object each shape
 *   file belongs to
 */
export function documentObjects(doc) {
	const types = new Map()
	for (const list of doc?.getElementsByTagName('Objects') ?? []) {
		for (const object of childElements(list, 'Object')) {
			types.set(object.getAttribute('name'), object.getAttribute('type'))
		}
	}
	const objects = new Map()
	const ownerOf = new Map()
	for (const data of doc?.getElementsByTagName('ObjectData') ?? []) {
		for (const object of childElements(data, 'Object')) {
			const name = object.getAttribute('name')
			objects.set(name, object)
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
	return { types, objects, ownerOf }
}

/**
 * @param {Element} object - An `<Object>`
 * @return {string[]} The names of its members: a container's or a group's `Group`
 */
export function membersOf(object) {
	const links = propertyValue(object, 'Group')
	return (links ? childElements(links, 'Link') : []).map((link) => link.getAttribute('value')).filter(Boolean)
}

/**
 * @param {?Document} gui - GuiDocument.xml
 * @return {Map<string, Element>} The `<ViewProvider>` of each object, by the object's name
 */
export function viewProvidersOf(gui) {
	const viewProviders = new Map()
	for (const data of gui?.getElementsByTagName('ViewProviderData') ?? []) {
		for (const viewProvider of childElements(data, 'ViewProvider')) {
			viewProviders.set(viewProvider.getAttribute('name'), viewProvider)
		}
	}
	return viewProviders
}
