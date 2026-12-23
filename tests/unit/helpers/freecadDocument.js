/**
 * FreeCAD documents made for a test: Document.xml and GuiDocument.xml in the layout FreeCAD
 * saves, zipped as a .fcstd, and what OCCT makes of a box.
 */
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js'

/**
 * @param {Record<string, string|Uint8Array>} entries - Entry name to its content
 * @return {ArrayBuffer} The ZIP archive
 */
export function fcstd(entries) {
	// Copied into this realm's Uint8Array: under jsdom, TextEncoder's arrays come from
	// another realm, and fflate takes anything that is not its own kind for a folder
	const encoded = Object.fromEntries(Object.entries(entries).map(([name, content]) => [name, new Uint8Array(Buffer.from(content))]))
	const zip = zipSync(encoded)
	return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength)
}

/**
 * @param {string} name - The property's name
 * @param {{at?: number[], angle?: number, axis?: number[]}} placement - Its position, and
 *   its turn in degrees about an axis
 * @return {string} A placement property, its angle in radians as FreeCAD saves it
 */
export function placementXml(name, { at = [0, 0, 0], angle = 0, axis = [0, 0, 1] }) {
	const [x, y, z] = at
	const [ox, oy, oz] = axis
	return `<Property name="${name}" type="App::PropertyPlacement"><PropertyPlacement Px="${x}" Py="${y}" Pz="${z}" Q0="0" Q1="0" Q2="0" Q3="1" A="${angle * Math.PI / 180}" Ox="${ox}" Oy="${oy}" Oz="${oz}"/></Property>`
}

/**
 * @param {Array<{name: string, type: string, shape?: string, group?: string[], label?: string, placement?: object, properties?: string}>} objects -
 *   Each object, the file of its `Shape`, the members of a container, its label (its name
 *   when not given), its Placement, and any other `<Property>` elements as XML
 * @return {string} Document.xml
 */
export function documentXml(objects) {
	const list = objects.map(({ name, type }) => `<Object type="${type}" name="${name}" id="1"/>`).join('')
	const data = objects.map(({ name, shape, group, label = name, placement, properties = '' }) => `<Object name="${name}"><Properties Count="1">${properties}${
		shape ? `<Property name="Shape" type="Part::PropertyPartShape"><Part file="${shape}"/></Property>` : ''
	}${group ? `<Property name="Group" type="App::PropertyLinkList"><LinkList count="${group.length}">${group.map((member) => `<Link value="${member}"/>`).join('')}</LinkList></Property>` : ''}${
		placement ? placementXml('Placement', placement) : ''
	}<Property name="Label" type="App::PropertyString"><String value="${label}"/></Property></Properties></Object>`).join('')
	return `<?xml version='1.0' encoding='utf-8'?>
<Document SchemaVersion="4"><Properties Count="0"/><Objects Count="${objects.length}">${list}</Objects><ObjectData Count="${objects.length}">${data}</ObjectData></Document>`
}

/**
 * @param {Record<string, {visible?: boolean, bodyMode?: number, properties?: string}>} providers -
 *   Each object's view provider: whether it is shown, a Body's display mode, and any other
 *   `<Property>` elements as XML
 * @return {string} GuiDocument.xml
 */
export function guiDocumentXml(providers) {
	const body = Object.entries(providers).map(([name, { visible = true, bodyMode, properties = '' }]) => `<ViewProvider name="${name}" expanded="0"><Properties Count="2">${properties}${
		bodyMode === undefined ? '' : `<Property name="DisplayModeBody" type="App::PropertyEnumeration"><Integer value="${bodyMode}"/></Property>`
	}<Property name="Visibility" type="App::PropertyBool"><Bool value="${visible}"/></Property></Properties></ViewProvider>`).join('')
	return `<?xml version='1.0' encoding='utf-8'?>
<Document SchemaVersion="1"><ViewProviderData Count="${Object.keys(providers).length}">${body}</ViewProviderData></Document>`
}

/**
 * What OCCT returns for a box: twelve triangles, two to a face.
 *
 * @param {number[]} [from] - Its lowest corner
 * @param {number} [size] - The length of its sides
 * @return {object} The result of ReadBrepFile
 */
export function occtBox([x, y, z] = [0, 0, 0], size = 10) {
	const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	return {
		success: true,
		root: { name: '', meshes: [0], children: [] },
		meshes: [{
			name: '',
			attributes: { position: { array: corners.flatMap(([a, b, c]) => [x + a * size, y + b * size, z + c * size]) } },
			index: { array: quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]) },
			brep_faces: quads.map((quad, i) => ({ first: 2 * i, last: 2 * i + 1, color: null })),
		}],
	}
}
