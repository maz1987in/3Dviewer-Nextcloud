/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * dxf-viewer's scene, with line types (lineTypes.js), and with what it draws otherwise than
 * CAD programs do laid out here.
 */

import { Entity } from 'dxf-viewer/src/DxfScene.js'
import { ParseSpecialChars } from 'dxf-viewer/src/TextRenderer.js'
import { DrawingTextRenderer } from './drawingText.js'
import { LineTypeScene } from './lineTypes.js'
import { alongSpline, throughFitPoints } from './splines.js'
import { wideArea } from './widePolyline.js'

/** A HATCH edge's kinds. */
const LINE_EDGE = 1
const SPLINE_EDGE = 4

/**
 * The scene a DXF drawing is laid out in.
 */
export class DrawingScene extends LineTypeScene {

	/**
	 * Called as the scene is built, once it has a text renderer and before that has any font.
	 *
	 * @param {object} dxf - The parsed file
	 * @return {Promise<void>}
	 */
	_FetchFonts(dxf) {
		this.textRenderer = new DrawingTextRenderer(this.textRenderer.fontFetchers, this.options.textOptions)
		return super._FetchFonts(dxf)
	}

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

	/**
	 * A polyline, with the area it covers when it has a width, which dxf-viewer leaves out.
	 * Its line is drawn all the same: clicks snap to it, and to the centres of its arcs.
	 *
	 * @param {object} entity - The POLYLINE or LWPOLYLINE entity
	 * @param {?object} blockCtx - The block it is in
	 * @yields {object} Its line and its area
	 */
	* _DecomposePolyline(entity, blockCtx = null) {
		if (!entity.areaOnly) {
			yield* super._DecomposePolyline(entity, blockCtx)
		}
		if (entity.isPolyfaceMesh || entity.is3dPolygonMesh || entity.is3dPolyline) {
			return
		}
		const own = (width, all) => Math.max(0, entity.width ?? width ?? all ?? 0) || 0
		const drawn = entity.includesCurveFitVertices || entity.includesSplineFitVertices
			? entity.vertices.filter((vertex) => vertex.splineVertex || vertex.curveFittingVertex)
			: entity.vertices
		const strips = []
		for (let i = 0; i < (entity.shape ? drawn.length : drawn.length - 1); i++) {
			const from = drawn[i]
			const to = drawn[(i + 1) % drawn.length]
			const points = [from]
			if (from.bulge) {
				this._GenerateBulgeVertices(points, from, to, from.bulge)
			} else {
				points.push(to)
			}
			const [start, end] = [own(from.startWidth, entity.startWidth) / 2, own(from.endWidth, entity.endWidth) / 2]
			const at = (step) => start + (end - start) * step / (points.length - 1)
			for (let step = 1; step < points.length; step++) {
				strips.push({ a: points[step - 1], b: points[step], from: at(step - 1), to: at(step) })
			}
		}
		if (!strips.some(({ from, to }) => from > 0 || to > 0)) {
			return
		}
		const { vertices, indices } = wideArea(strips, {
			closed: Boolean(entity.shape),
			pattern: this.tdvPattern(this._GetLineType(entity, null, blockCtx)),
			// As the line itself does: dxf-viewer takes one of two segments apart
			restart: strips.length <= 2,
		})
		if (indices.length > 0) {
			yield new Entity({
				type: Entity.Type.TRIANGLES,
				vertices,
				indices,
				layer: this._GetEntityLayer(entity, blockCtx),
				color: this._GetEntityColor(entity, blockCtx),
			})
		}
	}

	/**
	 * A spline: dxf-viewer ignores its weights, and cuts its corners off.
	 *
	 * @param {object} entity - The SPLINE entity
	 * @param {?object} blockCtx - The block it is in
	 * @yields {object} Its line
	 */
	* _DecomposeSpline(entity, blockCtx = null) {
		const vertices = alongSpline(entity).map(({ x, y }) => ({ x, y }))
		if (vertices.length > 1) {
			yield new Entity({
				type: Entity.Type.POLYLINE,
				vertices,
				layer: this._GetEntityLayer(entity, blockCtx),
				color: this._GetEntityColor(entity, blockCtx),
				lineType: this._GetLineType(entity, null, blockCtx),
			})
		}
	}

	/**
	 * The outlines of a hatch, the splines in them as they are drawn alone.
	 *
	 * @param {object} entity - The HATCH entity
	 * @return {object[]} The outlines, as dxf-viewer gives them
	 */
	_GetHatchBoundaryLoops(entity) {
		if (!entity.boundaryLoops?.some((loop) => loop.edges?.some(({ type }) => type === SPLINE_EDGE))) {
			return super._GetHatchBoundaryLoops(entity)
		}
		const straightened = (edge) => {
			if (edge.type !== SPLINE_EDGE) {
				return [edge]
			}
			const points = !edge.controlPoints && edge.fitPoints?.length > 1 ? throughFitPoints(edge.fitPoints, Boolean(edge.periodic)) : alongSpline(edge)
			return points.slice(1).map((end, i) => ({ type: LINE_EDGE, start: points[i], end }))
		}
		return super._GetHatchBoundaryLoops({
			...entity,
			boundaryLoops: entity.boundaryLoops.map((loop) => (loop.edges ? { ...loop, edges: loop.edges.flatMap(straightened) } : loop)),
		})
	}

}
