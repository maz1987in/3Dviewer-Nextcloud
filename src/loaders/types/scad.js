/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, SRGBColorSpace } from 'three'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { BaseLoader } from '../BaseLoader.js'
import { bytesOf } from '../usdCompanions.js'
import { recordDesign } from '../../openscad/designs.js'
import { changedSettings, readParameters } from '../../openscad/parameters.js'
import { runDesign } from '../../openscad/runDesign.js'
import { ERROR_TYPES, modelError, noGeometry } from '../../utils/error-handler.js'

/**
 * @param {Error} error - Why a design was not drawn (ScadError's kinds)
 * @return {Error} It, as the viewer says it
 */
function worded(error) {
	switch (error?.kind) {
	case 'empty':
		return noGeometry('OpenSCAD', error)
	case 'depth':
		return modelError(ERROR_TYPES.PARSING, t('threedviewer', 'This design calls itself too many times to be drawn in a browser.'), error)
	case 'design':
		// OpenSCAD's words name the line, for whoever writes the design; never read as HTML
		return modelError(ERROR_TYPES.PARSING, t('threedviewer', 'OpenSCAD could not draw this design: {reason}', { reason: error.message }, undefined, { escape: false, sanitize: false }), error)
	case 'download':
		return modelError(ERROR_TYPES.NETWORK, t('threedviewer', 'Network error. Please check your connection and try again.'), error)
	default:
		return error
	}
}

/**
 * A thumbnail is not made without a file the design names: it would stay, without what is
 * missing. The thumbnailer waits for the file, by its name.
 *
 * @param {string[]} missing - The files that were not found
 * @return {Error}
 */
function lacks(missing) {
	return Object.assign(new Error(`Missing files: ${missing.join(', ')}`), { missingFiles: missing })
}

/**
 * OpenSCAD designs (src/openscad/): programs that make a model, drawn by OpenSCAD itself.
 */
class ScadLoader extends BaseLoader {

	constructor() {
		super('ScadLoader', ['scad'])
	}

	/**
	 * @param {ArrayBuffer} arrayBuffer - The design
	 * @param {object} context - Loading context; `additionalFiles` are those it names, with
	 *   their paths from its folder (`_relativePath`)
	 * @return {Promise<object>} Load result, with the `missingFiles` it names
	 */
	async loadModel(arrayBuffer, context) {
		// OpenSCAD's messages name it
		const name = String(context.fileName || 'design.scad').split('/').pop()
		const design = {
			name,
			files: [
				{ path: name, bytes: new Uint8Array(arrayBuffer) },
				...await Promise.all((context.additionalFiles ?? []).map(async (file) => ({ path: file._relativePath || file.name, bytes: await bytesOf(file) }))),
			],
			parameters: null,
		}
		return this.draw(design, {}, context)
	}

	/**
	 * Draw a design, for the first time or again with other settings.
	 *
	 * @param {import('../../openscad/designs.js').ScadDesign} design - The design
	 * @param {object} values - The settings chosen, by name
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result, with the `missingFiles` it names
	 */
	async draw(design, values, context) {
		const inline = typeof window === 'undefined'
		let drawn
		try {
			drawn = await runDesign({
				name: design.name,
				files: design.files,
				settings: changedSettings(design.parameters ?? [], values),
				describe: design.parameters === null && !context.thumbnail,
			}, { signal: context.abortController?.signal, inline })
		} catch (error) {
			throw context.thumbnail && error?.missing?.length > 0 ? lacks(error.missing) : worded(error)
		}
		if (context.thumbnail && drawn.missing.length > 0) {
			throw lacks(drawn.missing)
		}
		design.parameters ??= readParameters(drawn.parameters)

		const model = drawn.flat ? await this.flatModel(drawn.flat) : this.solidModel(drawn.solid)
		recordDesign(model, design, { missing: drawn.missing, problems: drawn.problems })
		return { ...this.processModel(model, context), missingFiles: drawn.missing }
	}

	/**
	 * @param {Uint8Array} bytes - A flat design's outline, as DXF
	 * @return {Promise<THREE.Object3D>} It, as a drawing
	 */
	async flatModel(bytes) {
		const [{ readDxf }, { buildDrawing }] = await Promise.all([
			import('../../drawings/readDxf.js'),
			import('../../drawings/buildDrawing.js'),
		])
		const content = await readDxf(bytes.slice().buffer, async () => null)
		if (content.primitives.length === 0) {
			throw noGeometry('OpenSCAD', 'An empty outline')
		}
		return buildDrawing(content)
	}

	/**
	 * @param {{color: number[], positions: Float32Array}[]} solid - Triangles by colour
	 * @return {THREE.Object3D} A mesh for each colour
	 */
	solidModel(solid) {
		const meshes = solid.map(({ color: [red, green, blue, alpha = 255], positions }) => {
			const geometry = new BufferGeometry()
			geometry.setAttribute('position', new BufferAttribute(positions, 3))
			geometry.computeVertexNormals()
			const color = new Color().setRGB(red / 255, green / 255, blue / 255, SRGBColorSpace)
			const mesh = this.createMesh(geometry, this.createMaterial({
				color,
				side: DoubleSide,
				...(alpha < 255 ? { transparent: true, opacity: alpha / 255 } : {}),
			}))
			if (solid.length > 1) {
				mesh.name = `#${color.getHexString()}`
			}
			return mesh
		})
		const group = new Group()
		group.add(...meshes)
		return group
	}

}

/**
 * Draw a design that is open again, with other settings.
 *
 * @param {import('../../openscad/designs.js').ScadDesign} design - The design
 * @param {object} values - The settings chosen, by name
 * @param {AbortController} abortController - Ends it
 * @return {Promise<THREE.Object3D>} The model, centred as a loaded one is
 */
export async function redrawDesign(design, values, abortController) {
	return (await new ScadLoader().draw(design, values, { abortController })).object3D
}

export default ScadLoader
