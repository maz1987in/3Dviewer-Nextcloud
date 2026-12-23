/**
 * What Send to Slicer sends. A slicer reads an STL, OBJ or PLY as millimetres with Z up,
 * so the copy it gets is written in millimetres, whatever unit the model was drawn in, and
 * turned so that what is up in the viewer is up on the bed. A file goes as it is only when
 * that is what it holds.
 */

import { withExportState, withMillimetres } from './ownDisplayState.js'
import { drawnModel } from './drawnMeshes.js'

/**
 * Write the model with an exporter, as an export writes it, in millimetres and with Z up.
 *
 * @param {THREE.Object3D} object - The model
 * @param {number} millimetresPerUnit - Millimetres per scene unit (utils/sourceUnits.js)
 * @param {Function} parse - A single synchronous exporter `parse()` of the model it is given:
 *   this one, with its meshes as they are drawn (drawnMeshes.js)
 * @param {object} [options] - Options
 * @param {?object} [options.shown] - shownForExport.js's `exportScope`, to write only the parts showing or chosen:
 *   listed before withExportState shows the hidden ones again, left out around `parse`
 *   itself (passed in, so it loads only for such an export)
 * @param {string} [options.up] - `'z'` for a model whose Z axis is up, as chosen in Print
 *   check: it is not turned
 * @return {*} What `parse` returns
 */
export function parseInMillimetres(object, millimetresPerUnit, parse, { shown = null, up = 'y' } = {}) {
	const write = () => parse(drawnModel(object))
	const zUp = up !== 'z'
	if (!shown) {
		return withExportState(object, () => withMillimetres(object, millimetresPerUnit, write, { zUp }))
	}
	const plan = shown.planShownOnly(object)
	return withExportState(object, () => withMillimetres(object, millimetresPerUnit, () => shown.withPlan(plan, write), { zUp }))
}

/**
 * Whether the file itself is sent rather than a copy: its format is on the passthrough
 * list, and the numbers in it are what the slicer will take them for. A file whose unit
 * was chosen in the viewer (it records none) holds its numbers in that unit, so unless it
 * is millimetres it is converted.
 *
 * @param {object} file - What is known of the open file
 * @param {string} file.extension - Its lower-case extension
 * @param {string[]} file.passthroughFormats - Extensions sent as they are
 * @param {?(number|string)} file.fileId - Its id; without one there is nothing to send
 * @param {boolean} file.unitChosen - Whether a unit was chosen for it
 * @param {number} file.millimetresPerUnit - Millimetres per scene unit
 * @param {boolean} [file.shownOnly] - Only the parts showing are to be sent, which the
 *   file, holding every part, is not
 * @param {?THREE.Object3D[]} [file.chosen] - Only these parts are to be sent, likewise
 * @return {boolean}
 */
export function sendsFileAsIs({ extension, passthroughFormats, fileId, unitChosen, millimetresPerUnit, shownOnly = false, chosen = null }) {
	const list = Array.isArray(passthroughFormats) ? passthroughFormats.map((format) => String(format).toLowerCase()) : []
	if (shownOnly || chosen || !extension || !list.includes(extension) || !fileId) {
		return false
	}
	return !unitChosen || millimetresPerUnit === 1
}

/**
 * What to send a slicer: the format picked and the file as it is, unless the slicer opens
 * only some formats from a link (BambuStudio: 3MF; Cura: STL). Such a slicer gets the file as it is
 * only when it is in one of those formats, and otherwise a copy in the first of them.
 *
 * @param {object} choice - What is known
 * @param {?string[]} choice.linkFormats - The formats the slicer opens from a link, if limited
 * @param {string} choice.selected - The format picked in the dialog
 * @param {string} choice.extension - The open file's extension
 * @param {boolean} choice.asIs - Whether the file would be sent as it is (sendsFileAsIs)
 * @return {{format: string, asIs: boolean}}
 */
export function sendFormat({ linkFormats, selected, extension, asIs }) {
	if (!Array.isArray(linkFormats) || linkFormats.length === 0) {
		return { format: selected, asIs }
	}
	if (asIs && linkFormats.includes(String(extension).toLowerCase())) {
		return { format: String(extension).toLowerCase(), asIs: true }
	}
	return { format: linkFormats.includes(selected) ? selected : linkFormats[0], asIs: false }
}

/**
 * Whether the model has a face to write: a mesh with triangles. G-code is loaded as lines.
 *
 * @param {THREE.Object3D} object - The model
 * @param {object} [options] - Options
 * @param {?object} [options.shown] - shownForExport.js's `exportScope`, to count only the parts showing or chosen
 * @return {boolean}
 */
export function hasSurface(object, { shown = null } = {}) {
	if (shown && object) {
		return shown.withShownOnly(object, () => hasSurface(object))
	}
	let found = false
	object?.traverse?.((child) => {
		const geometry = child.isMesh ? child.geometry : null
		const count = geometry?.index ? geometry.index.count : geometry?.attributes?.position?.count
		if (count >= 3) {
			found = true
		}
	})
	return found
}

/**
 * The file name to send a slicer, its extension in lower case: eufyMake Studio opens a
 * ".3mf" but not a ".3MF", and BambuStudio neither a ".3Mf".
 *
 * @param {string} name - The file's name
 * @return {string}
 */
export function sentName(name) {
	const dot = name.lastIndexOf('.')
	return dot < 0 ? name : name.slice(0, dot) + name.slice(dot).toLowerCase()
}
