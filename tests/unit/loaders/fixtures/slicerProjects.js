/**
 * Projects as Bambu Studio, OrcaSlicer and PrusaSlicer save them, for the unit and browser
 * tests. Written by hand to the conventions in the slicers' own source (bbs_3mf.cpp,
 * 3mf.cpp, TriangleSelector.cpp), not saved by a slicer.
 */
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { bytes, CONTENT_TYPES, RELS } from './unitFixtures.js'

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
// Bottom, top, front, right, back, left: two triangles each
const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]

/** Triangles in one box */
export const BOX_TRIANGLES = FACES.length

/**
 * A mesh of boxes, one after another, as PrusaSlicer writes an object of several volumes.
 *
 * @param {Array<{at?: number[], size?: number, paint?: Object<number, string>}>} boxes - Where
 *   each is, how large, and the code its triangles are painted with, by their number in the box
 * @param {string} [attribute] - The attribute that holds a painted triangle's code
 * @return {string} The <mesh>
 */
export function boxes(boxes, attribute = 'paint_color') {
	let vertices = ''
	let triangles = ''
	boxes.forEach(({ at = [0, 0, 0], size = 10, paint = {} }, box) => {
		for (const corner of CORNERS) {
			const [x, y, z] = corner.map((c, axis) => at[axis] + c * size)
			vertices += `<vertex x="${x}" y="${y}" z="${z}"/>`
		}
		FACES.forEach((face, i) => {
			const [a, b, c] = face.map((v) => v + box * CORNERS.length)
			triangles += `<triangle v1="${a}" v2="${b}" v3="${c}"${paint[i] ? ` ${attribute}="${paint[i]}"` : ''}/>\n`
		})
	})
	return `<mesh><vertices>${vertices}</vertices><triangles>${triangles}</triangles></mesh>`
}

const model = (namespaces, resources, items) => '<?xml version="1.0" encoding="UTF-8"?>\n'
	+ `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ${namespaces}>`
	+ `<metadata name="Application">Slicer</metadata><resources>${resources}</resources><build>${items}</build></model>`

const metadata = (values, type = '') => Object.entries(values)
	.map(([key, value]) => `<metadata ${type ? `type="${type}" ` : ''}key="${key}" value="${value}"/>`).join('')

const archive = (files) => zipSync(Object.fromEntries(Object.entries({
	'[Content_Types].xml': CONTENT_TYPES,
	'_rels/.rels': RELS,
	...files,
}).filter(([, text]) => text !== null).map(([name, text]) => [name, bytes(text)])))

/**
 * A Bambu Studio or OrcaSlicer project: each object on the plate made of components whose
 * meshes are in a model part of their own.
 *
 * @param {Array<{settings?: object, volumes: Array<{mesh: string, subtype?: string, settings?: object, resources?: string, attributes?: string}>, file?: string, path?: string}>} objects -
 *   Each with its settings and its volumes', and the name of its model part in the archive and
 *   as its components write it
 * @param {object} [options]
 * @param {?string[]} [options.colours] - The filaments' colours; null for a project without settings
 * @param {Object<string, ?string>} [options.files] - Files to write otherwise, or (null) not at all
 * @param {string} [options.copies] - More <item> elements
 * @return {Uint8Array} The archive
 */
export function bambuProject(objects, { colours = ['#E03030', '#2050D0FF'], files = {}, copies = '' } = {}) {
	const namespaces = 'xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"'
	const parts = {}
	let next = 1
	let resources = ''
	let items = ''
	let config = ''
	objects.forEach((object, i) => {
		const { settings = {}, volumes, file = `3D/Objects/object_${i + 1}.model`, path = `/${file}` } = object
		let meshes = ''
		let components = ''
		let partSettings = ''
		for (const { mesh, subtype = 'normal_part', settings: own = {}, resources: colourGroups = '', attributes = '' } of volumes) {
			const id = next++
			meshes += `${colourGroups}<object id="${id}" type="${subtype === 'normal_part' ? 'model' : 'other'}"${attributes}>${mesh}</object>`
			components += `<component p:path="${path}" objectid="${id}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`
			partSettings += `<part id="${id}" subtype="${subtype}">${metadata(own)}<mesh_stat edges_fixed="0"/></part>`
		}
		const id = next++
		parts[file] = model(namespaces, meshes, '')
		resources += `<object id="${id}" type="model"><components>${components}</components></object>`
		items += `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${i * 40} 0 0" printable="1"/>`
		config += `<object id="${id}">${metadata(settings)}${partSettings}</object>`
	})
	return archive({
		...parts,
		'3D/3dmodel.model': model(namespaces, resources, items + copies),
		'Metadata/model_settings.config': `<?xml version="1.0" encoding="UTF-8"?>\n<config>${config}<plate>${metadata({ plater_id: 1 })}</plate></config>`,
		'Metadata/project_settings.config': colours && JSON.stringify({ filament_colour: colours, filament_type: colours.map(() => 'PLA'), name: 'project_settings' }),
		...files,
	})
}

/**
 * A PrusaSlicer project: each object one mesh with its volumes one after another.
 *
 * @param {Array<{settings?: object, boxes: object[], volumes: Array<{first: number, last: number, settings: object}>, resources?: string, attributes?: string}>} objects -
 *   Each with its settings, its mesh and its volumes
 * @param {object} [options]
 * @param {string} [options.config] - The lines of Slic3r_PE.config that give colours
 * @param {Object<string, ?string>} [options.files] - Files to write otherwise, or (null) not at all
 * @return {Uint8Array} The archive
 */
export function prusaProject(objects, { config = '; extruder_colour = "";"";""\n; filament_colour = #FF8000;#DB5182;#3EC0FF', files = {} } = {}) {
	let resources = ''
	let items = ''
	let settings = ''
	objects.forEach((object, i) => {
		const id = i + 1
		resources += `${object.resources ?? ''}<object id="${id}" type="model"${object.attributes ?? ''}>${boxes(object.boxes, 'slic3rpe:mmu_segmentation')}</object>`
		items += `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${i * 40} 0 0" printable="1"/>`
		settings += `<object id="${id}" instances_count="1">${metadata(object.settings ?? {}, 'object')}`
			+ object.volumes.map((volume) => `<volume firstid="${volume.first}" lastid="${volume.last}">${metadata(volume.settings, 'volume')}<mesh edges_fixed="0"/></volume>`).join('')
			+ '</object>'
	})
	return archive({
		'3D/3dmodel.model': model('xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06"', resources, items),
		'Metadata/Slic3r_PE_model.config': `<?xml version="1.0" encoding="UTF-8"?>\n<config>${settings}</config>`,
		'Metadata/Slic3r_PE.config': `; generated by PrusaSlicer\n\n; avoid_crossing_perimeters = 0\n${config}\n; fill_pattern = gyroid\n`,
		...files,
	})
}
