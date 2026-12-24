/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file as lines and triangles, with the colour and layer of each: the drawing as
 * dxf-viewer lays it out (text, dimensions, hatches, blocks), or the model in space when
 * the file holds one (dxfSolidModel.js).
 */

import { broughtToModel, draftingInSpace } from './draftingInSpace.js'
import { parseDxf } from './dxfEntities.js'
import { isModel, readModel } from './dxfSolidModel.js'
import { drawingFonts } from './drawingFonts.js'
import { DrawingScene } from './drawingScene.js'
import { readLineTypedPrimitives } from './lineTypes.js'
import { readDxfText } from './dxfText.js'
import { undrawnOf } from './undrawn.js'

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
 * The content of one of a drawing's spaces.
 *
 * @param {object} dxf - The parsed file
 * @param {boolean} modelOnly - Leave out what is on the printed sheets (paper space)
 * @param {?object[]} fonts - The opentype.js fonts its text is drawn in, in the order a
 *   character is looked for in them; null to draw it without its text
 * @return {Promise<{primitives: object[], lineTypes: Map<string, number[]>}>} Its points,
 *   lines and triangles, and the pattern of each line type they are drawn in
 */
async function layOut(dxf, modelOnly, fonts) {
	const scene = new DrawingScene({ sceneOptions: { ...CURVES, suppressPaperSpace: modelOnly } })
	await scene.Build(dxf, fonts && fonts.map((font) => async () => font))
	const primitives = [...readLineTypedPrimitives(scene)]
	const lineTypes = new Map()
	for (const primitive of primitives) {
		const pattern = primitive.lineType && (lineTypes.get(primitive.lineType) ?? scene.tdvPattern(primitive.lineType))
		if (pattern) {
			lineTypes.set(primitive.lineType, pattern)
		} else {
			primitive.lineType = null
		}
	}
	return { primitives, lineTypes }
}

/**
 * @typedef {object} DxfContent
 * @property {{type: string, layer: string, color: number, vertices: number[][], lineType: ?string, drafting: (boolean|undefined)}[]} primitives
 *   Points, lines and triangles; vertices of two coordinates in a drawing, three in a model.
 *   A line's `lineType` is null when it is continuous. `drafting` is for what a model has
 *   beside itself: text, hatches, dimensions, leaders
 * @property {Map<string, number[]>} lineTypes - The pattern of each line type, in the
 *   drawing's units: a dash for each length above zero, a gap below, a dot at zero
 * @property {boolean} flat - True for a drawing, false for a model in space
 * @property {Map<string, boolean>} layers - Every layer of the file, and whether it is on
 * @property {?number} unit - Millimetres per unit, or null when the file names none
 * @property {boolean} solids - Whether it holds solids, which can't be read
 * @property {import('./undrawn.js').Undrawn[]} undrawn - What of it isn't drawn, kind by kind
 */

/**
 * @param {ArrayBuffer} buffer - The file
 * @param {function(): Promise<object>} loadFont - Loads the font its text is drawn with, an
 *   opentype.js one; called only when there is text. Without it the text is left out
 * @param {?function(string[]): Promise<object[]>} [loadFallback] - Loads fonts for the
 *   characters that font lacks; called only when there are some. Without them they are
 *   drawn as question marks
 * @return {Promise<DxfContent>} What it holds
 * @throws {Error} When it is not a DXF, or is damaged
 */
export async function readDxf(buffer, loadFont, loadFallback = null) {
	const { dxf, solids } = parseDxf(readDxfText(buffer))
	const layers = new Map(Object.values(dxf.tables?.layer?.layers ?? {}).map((layer) => [layer.name, layer.visible !== false]))
	const unit = INSERT_UNITS[dxf.header?.$INSUNITS] ?? null

	const model = [...readModel(dxf)]
	if (isModel(dxf, model)) {
		const drafting = model.filter(({ type }) => type === 'DRAFTING')
		const own = model.filter(({ type }) => type !== 'DRAFTING')
		const laid = drafting.length > 0
			? await draftingInSpace(drafting, dxf, async (file) => layOut(file, true, await drawingFonts(dxf, loadFont, loadFallback)))
			: { primitives: [], lineTypes: new Map() }
		return {
			primitives: broughtToModel([...own, ...laid.primitives]),
			lineTypes: laid.lineTypes,
			flat: false,
			layers,
			unit,
			solids,
			undrawn: undrawnOf(dxf, true),
		}
	}
	const fonts = await drawingFonts(dxf, loadFont, loadFallback)
	let modelOnly = true
	let drawn = await layOut(dxf, modelOnly, fonts)
	if (drawn.primitives.length === 0) {
		// A file can have everything on its sheets
		modelOnly = false
		drawn = await layOut(dxf, modelOnly, fonts)
	}
	return { ...drawn, flat: true, layers, unit, solids, undrawn: undrawnOf(dxf, modelOnly) }
}
