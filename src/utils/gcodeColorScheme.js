/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The viewer's G-code colour setting, shown over the toolpath's own colouring.
 *
 * A toolpath is always loaded in its own colouring, a gradient from the first move to
 * the last, which is also what a background thumbnail draws. "Single colour" is a
 * viewer setting, so it goes through the registry of what viewer tools change on the
 * model (viewerMaterialProps), and a thumbnail made in the viewer draws the gradient too.
 * "By type" is one as well: a colour for walls, another for infill, as slicers show a print.
 *
 * Plain module, no Vue and no DOM.
 */

import { BufferAttribute, Color } from 'three'
import { FEATURES, kindsOf } from '../gcode/features.js'
import { restoreOwn, setForViewer } from './viewerMaterialProps.js'

// A layer's line object -> its colours by type, made the first time they are shown
const colorsByType = new WeakMap()

/**
 * @param {THREE.LineSegments} layer - A layer's moves
 * @return {THREE.BufferAttribute|null} A colour for each end of each move, or null when the
 *   file does not say what they are for
 */
function typeColors(layer) {
	const kinds = kindsOf(layer)
	if (!kinds) {
		return null
	}
	let attribute = colorsByType.get(layer)
	if (!attribute) {
		const palette = FEATURES.map(({ color }) => new Color(color).toArray().map((value) => Math.round(value * 255)))
		const colors = new Uint8Array(kinds.length * 6)
		kinds.forEach((kind, move) => {
			colors.set(palette[kind], move * 6)
			colors.set(palette[kind], move * 6 + 3)
		})
		attribute = new BufferAttribute(colors, 3, true)
		colorsByType.set(layer, attribute)
	}
	return attribute
}

/**
 * Show a toolpath in one colour, by the type of each move, or in its own gradient, which
 * a file that does not name its types shows for 'feature' too.
 *
 * @param {THREE.Object3D} toolpath - The `GCodeToolpath` group the G-code loader makes
 * @param {'single'|'feature'|'gradient'} mode - The viewer's colour mode
 * @param {string} color - The colour for 'single', as CSS
 */
export function applyGcodeColorScheme(toolpath, mode, color) {
	for (const layer of toolpath.children || []) {
		const material = layer.material
		if (!material) {
			continue
		}
		const colors = mode === 'feature' ? typeColors(layer) : null
		if (colors) {
			setForViewer(layer.geometry.attributes, 'color', colors)
		} else {
			restoreOwn(layer.geometry.attributes, 'color')
		}
		if (mode === 'single') {
			// One uniform colour, with the vertex colours off
			setForViewer(material, 'color', new Color(color))
			setForViewer(material, 'vertexColors', false)
		} else {
			// The colours of the moves, the gradient set during loading or the types', under the material's own white, so a single
			// colour picked before no longer tints it
			restoreOwn(material, 'color')
			restoreOwn(material, 'vertexColors')
		}
		// vertexColors is compiled into the shader
		material.needsUpdate = true
	}
}
