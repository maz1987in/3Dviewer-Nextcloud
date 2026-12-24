/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * dxf-viewer's scene, with line types (lineTypes.js), and with what it draws otherwise than
 * CAD programs do laid out here.
 */

import { ParseSpecialChars } from 'dxf-viewer/src/TextRenderer.js'
import { LineTypeScene } from './lineTypes.js'

/**
 * The scene a DXF drawing is laid out in.
 */
export class DrawingScene extends LineTypeScene {

	/**
	 * A block's attribute: dxf-viewer scales its height by its width factor, and gives it its
	 * INSERT's layer and colour whatever its own are.
	 *
	 * @param {object} entity - The ATTRIB entity
	 * @param {?object} blockCtx - The block it is in
	 * @yields {object} Its letters
	 */
	* _DecomposeAttribute(entity, blockCtx) {
		if (!this.textRenderer.canRender) {
			return
		}
		const insert = this.inserts.get(entity.ownerHandle)
		// As for anything in a block, layer 0 stands for the INSERT's, and BYBLOCK for its colour
		const placed = insert && (entity.layer ?? '0') === '0' ? { ...entity, layer: insert.layer ?? '0' } : entity
		yield* this.textRenderer.Render({
			text: ParseSpecialChars(entity.text),
			fontSize: entity.textHeight ?? 1,
			startPos: entity.startPoint,
			endPos: entity.endPoint,
			rotation: entity.rotation,
			hAlign: entity.horizontalJustification,
			vAlign: entity.verticalJustification,
			widthFactor: entity.scale || 1,
			layer: this._GetEntityLayer(placed, blockCtx),
			color: this._GetEntityColor(insert && entity.colorIndex === 0 ? insert : placed, blockCtx),
		})
	}

}
