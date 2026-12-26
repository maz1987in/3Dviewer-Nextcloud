/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { isFlatDrawing } from '../drawings/drawing.js'
import { offToolsFor } from '../utils/offTools.js'

/**
 * Which of the light viewer's tools there are for what is open (light/lightTools.js), in the
 * order of their tabs. Apart from the tools, as the page needs it to say whether to offer them.
 *
 * @param {?object} model - The model's root
 * @param {number} pieces - How many meshes, lines and point sets it has
 * @return {string[]} 'measure', 'crossSection' and 'parts', or fewer
 */
export function toolTabs(model, pieces) {
	if (!model) {
		return []
	}
	const { tdvPointCloud: pointCloud, tdvSplat: splat } = model.userData ?? {}
	const flat = isFlatDrawing(model)
	const toolpath = model.name === 'GCodeToolpath'
	const off = offToolsFor({ pointCloud, splat, drawing: flat })
	const offered = {
		// A toolpath is lines, with no surface to click
		measure: !toolpath,
		// Lines on a sheet have no inside
		crossSection: !flat,
		// A toolpath's pieces are its layers, and one part is no list
		parts: pieces > 1 && !toolpath,
	}
	return Object.keys(offered).filter((tool) => offered[tool] && !off.includes(tool))
}
