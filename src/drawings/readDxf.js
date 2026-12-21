/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file as lines and triangles, with the colour and layer of each: the drawing as
 * dxf-viewer lays it out (text, dimensions, hatches, blocks), or the model in space when
 * the file holds one (dxfSolidModel.js).
 */

import { DxfScene } from 'dxf-viewer/src/DxfScene.js'
import { SceneReader } from 'dxf-viewer/src/SceneReader.js'
import { parseDxf } from './dxfEntities.js'
import { isModel, readModel } from './dxfSolidModel.js'
import { readDxfText } from './dxfText.js'
import { logger } from '../utils/logger.js'

/** `$INSUNITS`, in millimetres per unit; a file that names none has 0, or no value. */
const INSERT_UNITS = Object.freeze({
	1: 25.4, // inches
	2: 304.8, // feet
	3: 1609344, // miles
	4: 1, // millimetres
	5: 10, // centimetres
	6: 1000, // metres
	7: 1e6, // kilometres
	8: 25.4e-6, // microinches
	9: 0.0254, // mils
	10: 914.4, // yards
	13: 0.001, // microns
	14: 100, // decimetres
	21: 1200000 / 3937, // US survey feet
})

/** Tolerances a curve is drawn to: the angle one segment turns, and the fewest segments. */
const CURVES = Object.freeze({ arcTessellationAngle: 5 * Math.PI / 180, minArcTessellationSubdivisions: 16 })

/**
 * The content of one of a drawing's spaces. Without the font it is drawn without its text.
 *
 * @param {object} dxf - The parsed file
 * @param {boolean} modelOnly - Leave out what is on the printed sheets (paper space)
 * @param {?function(): Promise<object>} loadFont - Loads the font its text is drawn with
 * @return {Promise<object[]>} Its points, lines and triangles
 */
async function layOut(dxf, modelOnly, loadFont) {
	let withoutFont = false
	const fonts = loadFont && [() => loadFont().catch((error) => {
		withoutFont = true
		throw error
	})]
	const scene = new DxfScene({ sceneOptions: { ...CURVES, suppressPaperSpace: modelOnly } })
	try {
		await scene.Build(dxf, fonts)
	} catch (error) {
		if (withoutFont) {
			logger.warn('readDxf', 'The font could not be loaded; text is left out', error)
			return layOut(dxf, modelOnly, null)
		}
		throw error
	}
	return [...new SceneReader(scene.scene).ReadPrimitives()]
}

/**
 * @typedef {object} DxfContent
 * @property {{type: string, layer: string, color: number, vertices: number[][]}[]} primitives
 *   Points, lines and triangles; vertices of two coordinates in a drawing, three in a model
 * @property {boolean} flat - True for a drawing, false for a model in space
 * @property {Map<string, boolean>} layers - Every layer of the file, and whether it is on
 * @property {?number} unit - Millimetres per unit, or null when the file names none
 * @property {boolean} solids - Whether it holds solids, which can't be read
 */

/**
 * @param {ArrayBuffer} buffer - The file
 * @param {function(): Promise<object>} loadFont - Loads the font its text is drawn with, an
 *   opentype.js one; called only when there is text
 * @return {Promise<DxfContent>} What it holds
 * @throws {Error} When it is not a DXF, or is damaged
 */
export async function readDxf(buffer, loadFont) {
	const { dxf, solids } = parseDxf(readDxfText(buffer))
	const layers = new Map(Object.values(dxf.tables?.layer?.layers ?? {}).map((layer) => [layer.name, layer.visible !== false]))
	const unit = INSERT_UNITS[dxf.header?.$INSUNITS] ?? null

	const model = [...readModel(dxf)]
	if (isModel(dxf, model)) {
		return { primitives: model, flat: false, layers, unit, solids }
	}
	let primitives = await layOut(dxf, true, loadFont)
	if (primitives.length === 0) {
		// A file can have everything on its sheets
		primitives = await layOut(dxf, false, loadFont)
	}
	return { primitives, flat: true, layers, unit, solids }
}
