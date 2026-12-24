/**
 * What a slicer's 3MF project says beside the 3MF standard: the colours of its filaments,
 * and for each object its volumes, the filament each prints in, and which are only helpers
 * (modifiers, support blockers and enforcers, negative parts).
 *
 * Bambu Studio, OrcaSlicer and their forks save it in one pair of files, PrusaSlicer in
 * another. docs/superpowers/specs/2026-12-24-slicer-3mf-projects-design.md has the formats.
 *
 * Plain module: the thumbnail worker runs it with its own XML parser.
 */

import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'

const BAMBU_PARTS = 'Metadata/model_settings.config'
const BAMBU_SETTINGS = 'Metadata/project_settings.config'
const PRUSA_PARTS = 'Metadata/Slic3r_PE_model.config'
const PRUSA_SETTINGS = 'Metadata/Slic3r_PE.config'
const SETTINGS_FILES = new Set([BAMBU_PARTS, BAMBU_SETTINGS, PRUSA_PARTS, PRUSA_SETTINGS])

/** What the slicers call a volume that is printed as a part; every other kind is a helper */
const BAMBU_PART = 'normal_part'
const PRUSA_PART = 'ModelPart'

const COLOUR = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i

/**
 * @typedef {object} Volume
 * @property {string} name - What the slicer calls it, or an empty string
 * @property {number} extruder - Its filament, from 1; 0 for its object's
 * @property {boolean} helper - Whether it is no part of what is printed
 * @property {string} [id] - The object its component places (Bambu Studio)
 * @property {number} [first] - Its first triangle in its object's mesh (PrusaSlicer)
 * @property {number} [last] - Its last
 */

/**
 * @typedef {object} SlicerProject
 * @property {Array<?string>} colours - Each filament's, as `#rrggbb`; null for one without
 * @property {Map<string, {name: string, extruder: number, volumes: Volume[]}>} objects - By
 *   the id of the object in the root model
 */

/**
 * @param {Element} parent - An element
 * @return {Element[]} Its child elements
 */
function childElements(parent) {
	const found = []
	for (let node = parent.firstChild; node; node = node.nextSibling) {
		if (node.nodeType === 1) {
			found.push(node)
		}
	}
	return found
}

/**
 * @param {Element} element - An object or a volume of the settings
 * @return {Map<string, string>} Its `<metadata key="…" value="…"/>`
 */
function metadataOf(element) {
	return new Map(childElements(element)
		.filter((child) => child.nodeName === 'metadata')
		.map((child) => [child.getAttribute('key'), child.getAttribute('value') ?? '']))
}

/**
 * @param {Map<string, string>} metadata - Of an object or a volume
 * @return {{name: string, extruder: number}} What both have
 */
function ownSettings(metadata) {
	const extruder = Number(metadata.get('extruder'))
	return { name: metadata.get('name') ?? '', extruder: Number.isInteger(extruder) && extruder > 0 ? extruder : 0 }
}

/**
 * @param {Element} element - A `<part>` or a `<volume>`
 * @return {?Volume} What it is; null for another element
 */
function volumeOf(element) {
	const metadata = metadataOf(element)
	if (element.nodeName === 'part') {
		return {
			...ownSettings(metadata),
			helper: (element.getAttribute('subtype') || BAMBU_PART) !== BAMBU_PART,
			id: element.getAttribute('id'),
		}
	}
	if (element.nodeName === 'volume') {
		return {
			...ownSettings(metadata),
			// Before there were other kinds, a flag said which volumes were modifiers
			helper: metadata.get('modifier') === '1' || (metadata.get('volume_type') || PRUSA_PART) !== PRUSA_PART,
			first: Number(element.getAttribute('firstid') ?? NaN),
			last: Number(element.getAttribute('lastid') ?? NaN),
		}
	}
	return null
}

/**
 * @param {?string} text - The settings of the objects, XML
 * @return {SlicerProject['objects']} Them; empty when it can't be read
 */
function readObjects(text) {
	const objects = new Map()
	const root = text ? new DOMParser().parseFromString(text, 'application/xml').documentElement : null
	for (const element of root?.nodeName === 'config' ? childElements(root) : []) {
		if (element.nodeName === 'object') {
			objects.set(element.getAttribute('id'), {
				...ownSettings(metadataOf(element)),
				volumes: childElements(element).map(volumeOf).filter(Boolean),
			})
		}
	}
	return objects
}

/**
 * @param {unknown} value - A colour as a slicer writes it, `#RRGGBB` or `#RRGGBBAA`
 * @return {?string} It as `#rrggbb`; null when it is none
 */
function colourOf(value) {
	const digits = typeof value === 'string' ? COLOUR.exec(value.trim())?.[1] : null
	return digits ? `#${digits.toLowerCase()}` : null
}

/**
 * @param {?string} text - Bambu Studio's settings, JSON
 * @return {Array<?string>} The filaments' colours
 */
function bambuColours(text) {
	try {
		const colours = JSON.parse(text ?? 'null')?.filament_colour
		return Array.isArray(colours) ? colours.map(colourOf) : []
	} catch {
		return []
	}
}

/**
 * @param {?string} text - PrusaSlicer's settings, a `; key = value` on each line
 * @return {Array<?string>} The extruders' colours: the one set for it, else its filament's
 */
function prusaColours(text) {
	const list = (key) => (new RegExp(`^;?[ \\t]*${key}[ \\t]*=(.*)$`, 'm').exec(text ?? '')?.[1] ?? '')
		.split(';').map((value) => colourOf(value.replaceAll('"', '')))
	const extruders = list('extruder_colour')
	const filaments = list('filament_colour')
	return Array.from({ length: Math.max(extruders.length, filaments.length) }, (_, i) => extruders[i] ?? filaments[i] ?? null)
}

/**
 * @param {Uint8Array} bytes - The 3MF archive
 * @return {?SlicerProject} What the slicer saved in it; null when no slicer did
 */
export function readSlicerProject(bytes) {
	const files = unzipSync(bytes, { filter: ({ name }) => SETTINGS_FILES.has(name) })
	const text = (name) => (files[name] ? strFromU8(files[name]) : null)
	if (files[BAMBU_PARTS] || files[BAMBU_SETTINGS]) {
		return { colours: bambuColours(text(BAMBU_SETTINGS)), objects: readObjects(text(BAMBU_PARTS)) }
	}
	if (files[PRUSA_PARTS] || files[PRUSA_SETTINGS]) {
		return { colours: prusaColours(text(PRUSA_SETTINGS)), objects: readObjects(text(PRUSA_PARTS)) }
	}
	return null
}
