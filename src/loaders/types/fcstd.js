import * as THREE from 'three'
import { unzip } from 'three/examples/jsm/libs/fflate.module.js'
import { BaseLoader } from '../BaseLoader.js'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { ERROR_TYPES, modelError, noGeometry, unreadable } from '../../utils/error-handler.js'
import { withCadReader } from '../../cad/readCad.js'
import { buildGroupFromOccResult } from '../occt-runtime.js'
import { setFileProperties } from '../../utils/fileProperties.js'
import { shapeLooks } from '../freecadColours.js'
import { drawnByLinks, linkedParts } from '../freecadLinks.js'
import { containerPlacements } from '../freecadPlacement.js'
import { CONTAINER_TYPES, childElements, documentObjects, firstElement, membersOf, numbers, propertyValue, readPlacement, viewProvidersOf } from '../freecadXml.js'

// FreeCAD writes `.brp`; `.brep` is the same format under its longer name
const BREP_ENTRY = /\.(brep|brp)$/i

// PartDesign Body display modes, in the order FreeCAD's ViewProviderBody lists them
const BODY_MODE_TIP = '1'

/**
 * @param {Uint8Array} bytes - An XML entry of the archive
 * @return {?Document} The parsed document, or null when there is no parser or it is malformed
 */
function parseXml(bytes) {
	if (!bytes || typeof DOMParser !== 'function') {
		return null
	}
	try {
		const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml')
		return doc.getElementsByTagName('parsererror').length > 0 ? null : doc
	} catch (error) {
		if (error?.name === 'XmlTooLargeError') {
			// The thumbnail worker's parser refuses a document this large; drawing every
			// entry instead would make a degraded thumbnail, so the load fails
			throw error
		}
		return null
	}
}

/**
 * The `.brp` entries of the objects FreeCAD shows.
 *
 * FreeCAD saves a shape for every feature, not only the result: a PartDesign Body with a
 * Pad and a Pocket stores the Pad's solid, the Pocket's result, the tool the Pocket cut
 * away (`AddSubShape`) and the Body's own copy of its tip; a Part workbench Cut stores its
 * base and tool. Drawn together they overlap, and a cutting tool sticks out of the part.
 * FreeCAD shows only what GuiDocument.xml marks visible, so only those are drawn: each
 * object's `Shape` property names its file in Document.xml.
 *
 * A Body or App::Part hides everything in it (its `Group`) without clearing the members'
 * own flags, so an object is drawn only when it and every container above it are shown:
 * the tip of a Body hidden after a Part Cut used it stays flagged visible, and would
 * otherwise stick out of the cut. A Body in its default "Through" display mode draws
 * nothing of its own, since its visible tip is drawn; in "Tip" mode it draws its own
 * shape and none of its members.
 *
 * @param {Record<string, Uint8Array>} entries - The archive, by entry name
 * @return {?Set<string>} Entry names to draw, possibly none; null when the archive has
 *   no GuiDocument.xml (FreeCADCmd saves none) or either document cannot be read
 */
export function visibleShapeEntries(entries) {
	return shownShapeFiles(parseXml(entries['Document.xml']), parseXml(entries['GuiDocument.xml']))
}

/**
 * What FreeCAD shows of a document's objects.
 *
 * @param {ReturnType<typeof documentObjects>} document - Document.xml's objects
 * @param {Map<string, Element>} viewProviders - GuiDocument.xml's view providers, by object
 * @return {{isDrawn: (name: string) => boolean, isFlaggedShown: (name: string) => boolean, isTipModeBody: (name: string) => boolean}}
 *   Whether an object is shown, by itself and every container above it; whether its own
 *   flag has it shown; and whether it is a Body that draws its own shape
 */
function visibilityIn({ types, objects }, viewProviders) {
	// Shown unless FreeCAD saved it hidden, as a view provider is by default
	const isFlaggedShown = (name) => {
		const visibility = viewProviders.has(name) ? propertyValue(viewProviders.get(name), 'Visibility') : null
		return visibility?.getAttribute('value') !== 'false'
	}
	const isTipModeBody = (name) => {
		if (types.get(name) !== 'PartDesign::Body') {
			return false
		}
		const mode = viewProviders.has(name) ? propertyValue(viewProviders.get(name), 'DisplayModeBody') : null
		return mode?.getAttribute('value') === BODY_MODE_TIP
	}

	// Each member's container, from the Group links of each Body and App::Part
	const containerOf = new Map()
	for (const [name, object] of objects) {
		if (!CONTAINER_TYPES.has(types.get(name))) {
			continue
		}
		for (const member of membersOf(object)) {
			if (member !== name && !containerOf.has(member)) {
				containerOf.set(member, name)
			}
		}
	}

	// Drawn when it and every container above it are shown, and no Body above it draws
	// itself in Tip mode instead. The walk stops at a container seen before, should a
	// crafted document link containers in a circle.
	const isDrawn = (name) => {
		if (!isFlaggedShown(name)) {
			return false
		}
		const seen = new Set([name])
		for (let container = containerOf.get(name); container !== undefined; container = containerOf.get(container)) {
			if (seen.has(container) || !isFlaggedShown(container) || isTipModeBody(container)) {
				return false
			}
			seen.add(container)
		}
		return true
	}

	return { isDrawn, isFlaggedShown, isTipModeBody }
}

/**
 * visibleShapeEntries, from the two documents already parsed.
 *
 * @param {?Document} doc - Document.xml
 * @param {?Document} gui - GuiDocument.xml
 * @param {ReturnType<typeof documentObjects>} [document] - Document.xml's objects
 * @param {ReturnType<typeof visibilityIn>} [shows] - What of them FreeCAD shows
 * @return {?Set<string>} As visibleShapeEntries
 */
function shownShapeFiles(doc, gui, document = documentObjects(doc), { isDrawn, isTipModeBody } = visibilityIn(document, viewProvidersOf(gui))) {
	if (!doc || !gui) {
		return null
	}

	const { types, objects } = document
	const linked = drawnByLinks(document)
	const shown = new Set()
	for (const [name, object] of objects) {
		const part = propertyValue(object, 'Shape')
		const file = part?.nodeName === 'Part' ? part.getAttribute('file') : null
		if (!file || linked.has(name) || !isDrawn(name)) {
			continue
		}
		if (types.get(name) === 'PartDesign::Body' && !isTipModeBody(name)) {
			continue
		}
		shown.add(file)
	}
	return shown
}

/** Units FreeCAD stores its quantities in, by property type. */
const UNITS = {
	'App::PropertyLength': 'mm',
	'App::PropertyDistance': 'mm',
	'App::PropertyArea': 'mm²',
	'App::PropertyVolume': 'mm³',
	'App::PropertyAngle': '°',
	'App::PropertyPercent': '%',
}

/**
 * Number types shown as they are. Any other quantity (a pressure, a mass, a speed) is
 * stored in a FreeCAD internal unit not named here, and a bare number would mislead.
 */
const PLAIN_NUMBERS = new Set(['App::PropertyFloat', 'App::PropertyFloatConstraint', 'App::PropertyPrecision', 'App::PropertyInteger', 'App::PropertyIntegerConstraint'])

/**
 * @param {string} type - A property's type
 * @param {number} number - Its value
 * @return {?object} The value with its unit, or as it is; null for a unit not known
 */
function quantity(type, number) {
	if (UNITS[type]) {
		return { number, unit: UNITS[type] }
	}
	return PLAIN_NUMBERS.has(type) ? { number } : null
}

/** Properties FreeCAD's property view does not list, or the Parts panel shows elsewhere. */
const NOT_LISTED = new Set(['Label', 'Label2', 'Visibility', 'ExpressionEngine', 'Proxy', 'Shape', 'AddSubShape', 'SuppressedShape', 'Group', 'Origin'])

/** Status bits of a hidden property: Hidden, and the type's PropHidden. */
const HIDDEN_BITS = [3, 26]

/** The most properties kept for one object; the panel shows no more. */
const MAX_PROPERTIES = 200

/**
 * One property's value, as the Parts panel shows it.
 *
 * @param {Element} property - A `<Property>`
 * @param {(name: string) => string} labelOf - An object's label, by its name
 * @return {?object} `{text}`, `{number, unit?}`, `{bool}`, `{list}`, `{vector, unit?}` or
 *   `{placement}`; null for a value with nothing readable in it
 */
function readValue(property, labelOf) {
	const type = property.getAttribute('type') || ''
	const value = firstElement(property)
	if (!value) {
		return null
	}
	const attribute = value.getAttribute('value')
	switch (value.nodeName) {
	case 'String':
	case 'Uuid':
		return attribute ? { text: attribute } : null
	case 'Float': {
		const number = Number.parseFloat(attribute)
		return Number.isFinite(number) ? quantity(type, number) : null
	}
	case 'Integer': {
		const number = Number.parseInt(attribute, 10)
		if (!Number.isFinite(number)) {
			return null
		}
		if (type === 'App::PropertyEnumeration' || value.getAttribute('CustomEnum') !== null) {
			// Only an enumeration that saves its own names says which it is
			const names = childElements(childElements(property, 'CustomEnumList')[0], 'Enum').map((entry) => entry.getAttribute('value'))
			return names[number] ? { text: names[number] } : null
		}
		return quantity(type, number)
	}
	case 'Bool':
		return attribute === 'true' || attribute === 'false' ? { bool: attribute === 'true' } : null
	case 'StringList': {
		const list = childElements(value, 'String').map((entry) => entry.getAttribute('value')).filter(Boolean)
		return list.length > 0 ? { list } : null
	}
	case 'PropertyVector': {
		const vector = numbers(value, ['valueX', 'valueY', 'valueZ'])
		return vector ? { vector, ...(type === 'App::PropertyVectorDistance' ? { unit: 'mm' } : {}) } : null
	}
	case 'PropertyPlacement':
		return readPlacement(value)
	case 'Link':
		return attribute ? { text: labelOf(attribute) } : null
	default:
		return null
	}
}

/**
 * @param {Element} property - A `<Property>`
 * @return {boolean} Whether FreeCAD's property view hides it
 */
function isHidden(property) {
	if (property.getAttribute('hide') === '1') {
		return true
	}
	const status = Number(property.getAttribute('status') || 0)
	return HIDDEN_BITS.some((bit) => Math.floor(status / 2 ** bit) % 2 === 1)
}

/**
 * What Document.xml says about the objects whose shapes are stored in the archive: for a
 * shape file, the label of the object it is, and its type, description and properties.
 * The solid of a PartDesign Body's tip is the Body: that is what a user named. The tip's
 * other shapes (the tool it cut with) stay the feature's.
 *
 * The document is indexed once; an object is described only when one of its files is
 * asked for, so a document of a thousand features costs the few that are drawn.
 *
 * @param {?Document} doc - Document.xml
 * @return {(file: string) => ?{label: string, data: object}} By shape file; null for a
 *   file no object names
 */
export function describeShapeFiles(doc) {
	if (!doc) {
		return () => null
	}
	const types = new Map()
	for (const list of doc.getElementsByTagName('Objects')) {
		for (const object of childElements(list, 'Object')) {
			types.set(object.getAttribute('name'), object.getAttribute('type') || '')
		}
	}
	const objects = new Map()
	for (const data of doc.getElementsByTagName('ObjectData')) {
		for (const object of childElements(data, 'Object')) {
			objects.set(object.getAttribute('name'), object)
		}
	}
	const properties = (object) => childElements(object, 'Properties').flatMap((list) => childElements(list, 'Property'))
	const labelOf = (name) => (objects.has(name) ? propertyValue(objects.get(name), 'Label')?.getAttribute('value') : null) || name

	const bodyOfTip = new Map()
	for (const [name, object] of objects) {
		const tip = types.get(name) === 'PartDesign::Body' ? propertyValue(object, 'Tip')?.getAttribute('value') : null
		if (tip) {
			bodyOfTip.set(tip, name)
		}
	}

	// Each shape file's object: the Body for its tip's own solid
	const ownerOf = new Map()
	for (const [name, object] of objects) {
		for (const property of properties(object)) {
			const value = firstElement(property)
			const file = value?.nodeName === 'Part' ? value.getAttribute('file') : null
			if (file && !ownerOf.has(file)) {
				const isSolid = property.getAttribute('name') === 'Shape'
				ownerOf.set(file, (isSolid && bodyOfTip.get(name)) || name)
			}
		}
	}

	const describe = (name) => {
		const groups = new Map([[null, []]])
		let kept = 0
		for (const property of properties(objects.get(name))) {
			const propertyName = property.getAttribute('name')
			if (kept === MAX_PROPERTIES || !propertyName || NOT_LISTED.has(propertyName) || propertyName.startsWith('_') || isHidden(property)) {
				continue
			}
			const value = readValue(property, labelOf)
			if (value) {
				const group = property.getAttribute('group') || null
				if (!groups.has(group)) {
					groups.set(group, [])
				}
				groups.get(group).push({ name: propertyName, value })
				kept += 1
			}
		}
		return {
			kind: 'freecad',
			type: types.get(name) || '',
			description: propertyValue(objects.get(name), 'Label2')?.getAttribute('value') || '',
			groups: [...groups].filter(([, list]) => list.length > 0).map(([group, list]) => ({ name: group, properties: list })),
		}
	}

	const cache = new Map()
	return (file) => {
		const owner = ownerOf.get(file)
		if (owner === undefined) {
			return null
		}
		if (!cache.has(owner)) {
			cache.set(owner, { label: labelOf(owner), data: describe(owner) })
		}
		return cache.get(owner)
	}
}

/**
 * FCSTD loader — FreeCAD native document format.
 *
 * An FCSTD file is a ZIP archive containing one `Document.xml` (assembly
 * metadata) and one or more B-Rep files (the actual geometry). FreeCAD
 * saves those as `*.brp` (e.g. `PartShape.brp`); some exporters write
 * `*.brep`. We extract every entry with either extension and parse each
 * one with the shared OCCT runtime, combining the results into a single
 * Three.js group.
 *
 * FreeCAD also stores the shape of every intermediate feature, so only
 * the objects `GuiDocument.xml` marks visible are drawn (see
 * visibleShapeEntries). When that cannot be read, or leaves nothing to
 * draw, every entry is drawn as before. Each body is named by the label of
 * the object it is, and keeps that object's properties for the Parts panel
 * (describeShapeFiles). A B-Rep entry holds its shape where the object's
 * own Placement puts it; the Placements of the App::Part, Body or assembly
 * it is in are applied here (containerPlacements). Its colours are in
 * `GuiDocument.xml` and the files that names (shapeLooks).
 * A link (App::Link) draws the object it links to; one in another file is
 * counted, for the viewer to say so (linkedParts).
 *
 * Compressed entries (most FCSTD bodies are deflate-compressed) are
 * handled transparently by fflate's `unzip`.
 */
class FcstdLoader extends BaseLoader {

	constructor() {
		super('FCSTDLoader', ['fcstd'])
	}

	async loadModel(arrayBuffer, context) {
		// One worker reads every shape of the document
		return withCadReader('occt', { signal: context?.abortController?.signal }, (read) => this.loadDocument(arrayBuffer, context, read))
	}

	/**
	 * @param {ArrayBuffer} arrayBuffer - The .fcstd zip
	 * @param {object} context - Loading context
	 * @param {(job: object) => Promise<object>} read - Reads a shape with OCCT (readCad.js)
	 * @return {Promise<object>} Load result
	 */
	async loadDocument(arrayBuffer, context, read) {
		const entries = await this.unzipEntries(arrayBuffer)
		const brepNames = Object.keys(entries).filter(name => BREP_ENTRY.test(name))

		if (brepNames.length === 0) {
			throw noGeometry('FCStd', 'FCSTD archive contains no .brep or .brp geometry entries')
		}

		const doc = parseXml(entries['Document.xml'])
		const gui = parseXml(entries['GuiDocument.xml'])
		const document = documentObjects(doc)
		const viewProviders = viewProvidersOf(gui)
		const shows = visibilityIn(document, viewProviders)
		const shown = shownShapeFiles(doc, gui, document, shows)
		// Names and properties are extras: a document they cannot be read from still draws
		let describeFile = () => null
		try {
			describeFile = describeShapeFiles(doc)
		} catch (error) {
			this.logWarning('FCSTD: could not read names from Document.xml', { error: error.message })
		}
		const about = (name) => {
			try {
				return describeFile(name)
			} catch (error) {
				this.logWarning('FCSTD: could not describe body', { name, error: error.message })
				return null
			}
		}
		const placements = containerPlacements(document)
		const lookOf = shapeLooks(document, viewProviders, entries)
		const { links, inOtherFiles } = linkedParts(document, shows, placements.above, entries)
		const visibleNames = shown ? brepNames.filter(name => shown.has(name)) : []

		const root = new THREE.Group()
		root.name = 'FCSTD'

		// Each shape is read once, however many links draw it: null for one with nothing to draw
		const bodies = new Map()
		const bodyOf = async (name) => {
			if (!bodies.has(name)) {
				bodies.set(name, entries[name] ? await this.readBody(read, entries[name], name, lookOf(name)) : null)
			}
			// A copy sharing its triangles and colours, as a node stands in one place only
			return bodies.get(name)?.clone() ?? null
		}
		const draw = async (name, parent, placement, label) => {
			const body = await bodyOf(name)
			if (!body) {
				return
			}
			const said = about(name)
			body.name = label || said?.label || name.replace(BREP_ENTRY, '')
			if (said) {
				setFileProperties(body, said.data)
			}
			if (placement) {
				body.applyMatrix4(placement)
			}
			parent.add(body)
		}
		const drawAll = async (names) => {
			for (const name of names) {
				await draw(name, root, placements.ofFile(name))
			}
		}

		const hasLinks = links.length > 0 || inOtherFiles > 0
		await drawAll(visibleNames.length > 0 || (shown && hasLinks) ? visibleNames : brepNames)
		// After the shapes, so what counts a model's parts in order counts those as before
		for (const { label, parts } of links) {
			if (parts.length === 1) {
				await draw(parts[0].file, root, parts[0].matrix, label)
				continue
			}
			const group = new THREE.Group()
			group.name = label
			for (const { file, matrix } of parts) {
				await draw(file, group, matrix)
			}
			if (group.children.length > 0) {
				root.add(group)
			}
		}
		if (root.children.length === 0 && visibleNames.length > 0 && !hasLinks) {
			// Nothing visible could be tessellated (only sketches are shown, say)
			await drawAll(brepNames.filter(name => !shown.has(name)))
		}

		if (root.children.length === 0 && inOtherFiles > 0) {
			throw modelError(ERROR_TYPES.EMPTY, t('threedviewer', 'This FreeCAD document is made of parts kept in other files, which the viewer does not open.'), 'FCSTD: only links to other documents')
		}
		if (root.children.length === 0) {
			throw noGeometry('FCStd', 'FCSTD: no bodies could be tessellated')
		}

		this.logInfo('FCSTD model loaded successfully', {
			bodies: root.children.length,
			entries: brepNames.length,
			visible: shown ? visibleNames.length : null,
			links: links.length,
			inOtherFiles,
		})

		const result = this.processModel(root, context)
		return inOtherFiles > 0 ? { ...result, leftOut: { inOtherFiles } } : result
	}

	/**
	 * Tessellate one B-Rep entry. A body that fails or has no triangles is logged and left
	 * out, so one bad body does not take out the document.
	 *
	 * @param {(job: object) => Promise<object>} read - Reads a shape with OCCT (readCad.js)
	 * @param {Uint8Array} bytes - The entry
	 * @param {string} name - Its name
	 * @param {object} [look] - What it is drawn in (shapeLooks)
	 * @return {Promise<?THREE.Group>} The body, where its `.brp` has it, or null
	 */
	async readBody(read, bytes, name, look) {
		try {
			const result = await read({ format: 'brep', bytes, look })
			if (!result.success || result.meshes.length === 0) {
				this.logWarning('FCSTD: skipped body with no tessellation', { name })
				return null
			}
			const group = buildGroupFromOccResult(result, this.loaderName, 'FCStd')
			if (look?.opacity < 1) {
				group.traverse((node) => [node.material ?? []].flat().forEach((material) => {
					material.transparent = true
					material.opacity = look.opacity
				}))
			}
			return group
		} catch (e) {
			if (e?.name === 'AbortError') {
				throw e
			}
			this.logWarning('FCSTD: body parse failed', { name, error: e.message })
			return null
		}
	}

	/**
	 * fflate's `unzip` is callback-based; wrap in a Promise for await.
	 *
	 * @param {ArrayBuffer} arrayBuffer - the .fcstd zip
	 * @return {Promise<Record<string, Uint8Array>>} name → decompressed bytes
	 */
	async unzipEntries(arrayBuffer) {
		const bytes = new Uint8Array(arrayBuffer)
		return new Promise((resolve, reject) => {
			unzip(bytes, (err, unzipped) => {
				if (err) reject(unreadable('FCStd', err))
				else resolve(unzipped)
			})
		})
	}

}

export default FcstdLoader
