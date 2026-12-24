import { Color, SRGBColorSpace } from 'three'
import { membersOf, propertyValue } from './freecadXml.js'

/** Bytes a material takes in FreeCAD 1.0's list: four packed colours and two floats. */
const MATERIAL_BYTES = 24

/**
 * @param {number} value - A colour as FreeCAD packs it: red in the top byte, then green and
 *   blue. The lowest byte is left alone: 0 is opaque up to 0.21, and 255 after it
 * @return {number[]} Red, green and blue in 0..1, linear, as OCCT gives a colour
 */
function linear(value) {
	const channel = (shift) => ((value >>> shift) & 0xff) / 255
	return new Color().setRGB(channel(24), channel(16), channel(8), SRGBColorSpace).toArray()
}

/**
 * A list FreeCAD saves in a file of its own: how many there are, then each.
 *
 * @param {Uint8Array} [bytes] - The file
 * @param {number} size - Bytes each entry takes
 * @param {(view: DataView, at: number) => ?object} read - Reads the entry at a byte
 * @return {?object[]} The entries; null when the file is not such a list
 */
function readList(bytes, size, read) {
	if (!bytes || bytes.byteLength < 4) {
		return null
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const count = view.getUint32(0, true)
	if (count === 0 || 4 + count * size > bytes.byteLength) {
		return null
	}
	const entries = []
	for (let i = 0; i < count; i++) {
		const entry = read(view, 4 + i * size)
		if (entry === null) {
			return null
		}
		entries.push(entry)
	}
	return entries
}

/**
 * One of FreeCAD 1.0's materials: its ambient, diffuse, specular and emissive colours, its
 * shininess, and how see-through it is, both 0..1.
 *
 * @param {DataView} view - The list
 * @param {number} at - Where it starts
 * @return {?{colour: number[], transparency: number}} Null for one no part could have
 */
function readMaterial(view, at) {
	const shininess = view.getFloat32(at + 16, true)
	const transparency = view.getFloat32(at + 20, true)
	const fraction = (value) => value >= 0 && value <= 1
	return fraction(shininess) && fraction(transparency) ? { colour: linear(view.getUint32(at + 4, true)), transparency } : null
}

/**
 * What one view provider says of its part's colour.
 *
 * @param {Element} [viewProvider] - A `<ViewProvider>` of GuiDocument.xml
 * @param {Record<string, Uint8Array>} entries - The archive
 * @return {?{colour: ?number[], faces: ?number[][], opacity: number}} The part's colour,
 *   each face's, and how solid it is; null when it saves no colour
 */
function readLook(viewProvider, entries) {
	if (!viewProvider) {
		return null
	}
	const fileOf = (name) => entries[propertyValue(viewProvider, name)?.getAttribute('file')]
	// FreeCAD 1.0 saves a material a face, or one for the part, in place of the two colours
	const materials = readList(fileOf('ShapeAppearance'), MATERIAL_BYTES, readMaterial)
	const packed = Number.parseInt(propertyValue(viewProvider, 'ShapeColor')?.getAttribute('value'), 10)
	const colour = Number.isFinite(packed) ? linear(packed) : materials?.[0].colour ?? null
	const faces = readList(fileOf('DiffuseColor'), 4, (view, at) => linear(view.getUint32(at, true)))
		?? materials?.map((material) => material.colour) ?? null
	if (!colour && !faces) {
		return null
	}
	const percent = Number.parseFloat(propertyValue(viewProvider, 'Transparency')?.getAttribute('value'))
	const transparency = Number.isFinite(percent) ? percent / 100 : materials?.[0].transparency ?? 0
	return { colour, faces, opacity: 1 - Math.min(1, Math.max(0, transparency)) }
}

/**
 * The colours FreeCAD shows a document's shapes in.
 *
 * A Body gives its colour to its features as it is set, so the feature it shows has it too;
 * the Body's is read only for one that saves none.
 *
 * @param {ReturnType<import('./freecadXml.js').documentObjects>} document - Document.xml's objects
 * @param {Map<string, Element>} viewProviders - GuiDocument.xml's view providers, by object
 * @param {Record<string, Uint8Array>} entries - The archive
 * @return {(file: string) => ?{colour: ?number[], faces: ?number[][], opacity: number}} What
 *   a shape file is drawn in, as readLook gives it
 */
export function shapeLooks({ types, objects, ownerOf }, viewProviders, entries) {
	const bodyOf = new Map()
	for (const [name, object] of objects) {
		if (types.get(name) === 'PartDesign::Body') {
			membersOf(object).forEach((member) => bodyOf.set(member, name))
		}
	}
	return (file) => {
		const owner = ownerOf.get(file)
		return readLook(viewProviders.get(owner), entries) ?? readLook(viewProviders.get(bodyOf.get(owner)), entries)
	}
}

/**
 * Colour what OCCT read from a shape file, which holds no colours.
 *
 * @param {object} result - The result of ReadBrepFile, changed
 * @param {{colour: ?number[], faces: ?number[][]}} look - What it is drawn in
 */
export function paintResult(result, { colour, faces }) {
	const drawn = result.meshes.flatMap((mesh) => mesh.brep_faces ?? [])
	// FreeCAD and OCCT list a shape's faces in the same order; one list of another length
	// belongs to an older state of the shape, or is the part's one colour
	const each = faces && faces.length === drawn.length ? faces : null
	for (const mesh of result.meshes) {
		mesh.color = colour ?? faces[0]
	}
	drawn.forEach((face, i) => {
		face.color = each ? each[i] : null
	})
}
