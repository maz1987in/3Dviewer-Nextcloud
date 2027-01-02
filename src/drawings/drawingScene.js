/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * dxf-viewer's scene, with line types (lineTypes.js), and with what it draws otherwise than
 * CAD programs do laid out here.
 */

import { BatchingKey } from 'dxf-viewer/src/BatchingKey.js'
import { Entity } from 'dxf-viewer/src/DxfScene.js'
import { ParseSpecialChars } from 'dxf-viewer/src/TextRenderer.js'
import earcut from 'earcut'
import { Vector2 } from 'three'
import { DrawingTextRenderer } from './drawingText.js'
import { inDrawOrder } from './drawOrder.js'
import { BY_BLOCK, BY_LAYER } from './dxfReaders.js'
import { BACKGROUND } from './legibleColor.js'
import { boundsOf, Levels, MAX_LEVEL, startOf } from './levels.js'
import { LineTypeScene } from './lineTypes.js'
import { alongSpline, throughFitPoints } from './splines.js'
import { hasWidth, wideArea } from './widePolyline.js'

/** A HATCH edge's kinds. */
const LINE_EDGE = 1
const SPLINE_EDGE = 4

/** Cells along each side of the grid that finds what lies on what (levels.js), in the drawing and in a block. */
const CELLS = 256
const BLOCK_CELLS = 48

/** Cells looked at in blocks before the small ones among the rest get fewer, for a drawing with thousands. */
const BLOCK_WORK = 4000000
const FEWER_CELLS = 16
const SMALL_BLOCK = 50

/** The blocks that CAD programs draw dimensions as. */
const DIMENSION_BLOCK = /^\*D\d/i

/** The entities whose triangles are letters or arrowheads, and lie on fills as lines do. */
const TEXTS = new Set(['TEXT', 'MTEXT', 'ATTRIB', 'DIMENSION'])

/** Those whose triangles are fills, and can be seen through. */
const FILLS = new Set(['HATCH', 'SOLID', 'LWPOLYLINE', 'POLYLINE'])

/**
 * A batch's key, with the level its content is painted on, whether that is text, and how solid.
 */
class LevelKey extends BatchingKey {

	/**
	 * @param {BatchingKey} key - The key without them
	 * @param {number} level - The level; in a block, above the one the block is placed on
	 * @param {boolean} isText - Whether it is text
	 * @param {number} opacity - How solid it is; 1 is wholly
	 */
	constructor(key, level, isText, opacity) {
		super(key.layerName, key.blockName, key.geometryType, key.color, key.lineType)
		this.level = level
		this.isText = isText
		this.opacity = opacity
	}

	/**
	 * @param {LevelKey} other - Another
	 * @return {number} Below 0 when this one is first, above when the other is
	 */
	Compare(other) {
		return super.Compare(other) || this.level - other.level || Number(this.isText) - Number(other.isText) || other.opacity - this.opacity
	}

}

/**
 * The scene a DXF drawing is laid out in.
 */
export class DrawingScene extends LineTypeScene {

	/**
	 * @param {object} dxf - The parsed file
	 * @param {?Function[]} fontFetchers - As DxfScene.Build takes them
	 * @return {Promise<void>}
	 */
	async Build(dxf, fontFetchers) {
		const ordered = inDrawOrder(dxf)
		this.tdvEntities = ordered.entities
		this.tdvLevel = 0
		this.tdvIsText = false
		this.tdvOpacity = 1
		this.tdvLayerOpacities = dxf.layerOpacities ?? new Map()
		this.tdvCovering = new Map()
		this.tdvBounds = new Map()
		// What has levels, only that which has fills: by the block's name, the drawing under null
		this.tdvHolders = new Map([ordered, ...Object.values(ordered.blocks)]
			.filter((holder) => this.tdvCovers(holder, ordered))
			.map((holder) => [holder === ordered ? null : holder.name, holder]))
		this.tdvHasMasks = [ordered, ...Object.values(ordered.blocks)].some(({ entities }) => entities?.some(({ type }) => type === 'WIPEOUT'))
		this.tdvCurrent = null
		this.tdvBlockWork = 0
		this.tdvTops = new Map()
		return super.Build(ordered, fontFetchers)
	}

	/**
	 * The levels of what is being read: the blocks one by one, then the drawing. Only the one
	 * grid is kept, as a drawing can have thousands of blocks.
	 *
	 * @param {?string} name - The block's name, or null for the drawing
	 * @return {?Levels} Its levels; null when nothing in it covers anything
	 */
	tdvLevelsOf(name) {
		if (!this.tdvHolders.has(name)) {
			return null
		}
		if (this.tdvCurrent?.name !== name) {
			if (this.tdvCurrent) {
				this.tdvTops.set(this.tdvCurrent.name, this.tdvCurrent.levels.top)
				this.tdvBlockWork += this.tdvCurrent.levels.work
			}
			const entities = this.tdvHolders.get(name).entities.filter((entity) => this._FilterEntity(entity))
			let cells = CELLS
			if (name !== null) {
				const placesNone = entities.every(({ type }) => type !== 'INSERT' && type !== 'DIMENSION')
				cells = this.tdvBlockWork > BLOCK_WORK && placesNone && entities.length <= SMALL_BLOCK ? FEWER_CELLS : BLOCK_CELLS
				if (entities.length === 1 && placesNone) {
					// It places nothing else, so there is nothing to tell apart
					cells = 1
				}
			}
			this.tdvCurrent = { name, levels: new Levels(entities, cells, (entity) => this.tdvCornersOf(entity), this.tdvCurrent?.levels) }
		}
		return this.tdvCurrent.levels
	}

	/**
	 * @param {object[]} entities - The drawing's, or a block's
	 * @return {?object} Where most of them are, masks aside; null when nothing says
	 */
	tdvBoundsOf(entities) {
		// What places a block that draws nothing is nowhere, whatever its position says
		return boundsOf(entities.filter((entity) => this._FilterEntity(entity)), (entity) => (entity.type === 'INSERT' ? this.tdvCornersOf(entity) ?? [] : null))
	}

	/**
	 * Choose the point that vertices are kept from, as 32-bit numbers: dxf-viewer takes the
	 * first one, which could be that of a mask far from everything else. Called as one is
	 * written: what has a start is taken to have something in it.
	 *
	 * @param {?object} blockCtx - The block that is being read, or null
	 */
	tdvStartFrom(blockCtx) {
		const block = blockCtx?.block
		if (block ? block.offset !== null : this.origin !== null) {
			return
		}
		const entities = (block?.data.entities ?? this.tdvEntities).filter((entity) => this._FilterEntity(entity))
		const start = startOf(entities, (entity) => this.tdvCornersOf(entity))
		if (!start) {
			return
		}
		if (block) {
			// In the block's own coordinates: placing it takes its base point off
			block.offset = new Vector2(start.x, start.y)
		} else {
			this.origin = { x: start.x, y: start.y }
		}
	}

	/**
	 * @param {number} opacity - How solid a fill in a block is
	 * @param {?string} layerName - The layer the block is placed on
	 * @param {number} own - How solid the INSERT is
	 * @return {number} How solid the fill is there, from 0.1 to 1
	 */
	tdvOpacityPlaced(opacity, layerName, own) {
		if (opacity === BY_LAYER) {
			return this.tdvLayerOpacities.get(layerName) ?? 1
		}
		return opacity === BY_BLOCK ? own : opacity
	}

	/**
	 * @param {object} entity - An entity
	 * @param {?object} blockCtx - The block it is in
	 * @return {number} How solid it is, from 0.1 to 1; or in a block, BY_LAYER or BY_BLOCK
	 *   when that is known only where the block is placed
	 */
	tdvOpacityOf(entity, blockCtx) {
		const own = entity.opacity ?? BY_LAYER
		if (own === BY_BLOCK) {
			return blockCtx ? BY_BLOCK : 1
		}
		if (own !== BY_LAYER) {
			return own
		}
		const layer = this._GetEntityLayer(entity, blockCtx)
		return blockCtx && (layer === null || layer === '0') ? BY_LAYER : this.tdvLayerOpacities.get(layer) ?? 1
	}

	/**
	 * @param {object} entity - An entity
	 * @return {?object[]} The corners of the block it places, about; null when it places none
	 */
	tdvCornersOf(entity) {
		const block = entity.type === 'INSERT' ? this.blocks.get(entity.name)?.data : null
		if (!block?.entities || !entity.position) {
			return null
		}
		if (!this.tdvBounds.has(block)) {
			// So that a block placed in itself ends here
			this.tdvBounds.set(block, null)
			this.tdvBounds.set(block, this.tdvBoundsOf(block.entities))
		}
		const bounds = this.tdvBounds.get(block)
		if (!bounds) {
			return null
		}
		const { x, y, width, height } = bounds
		const angle = (entity.rotation || 0) * Math.PI / 180
		const mirrored = entity.extrusionDirection?.z < 0 ? -1 : 1
		return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([cornerX, cornerY]) => {
			const [right, up] = [(cornerX - (block.position?.x ?? 0)) * (entity.xScale || 1), (cornerY - (block.position?.y ?? 0)) * (entity.yScale || 1)]
			return {
				x: mirrored * (entity.position.x + right * Math.cos(angle) - up * Math.sin(angle)),
				y: entity.position.y + right * Math.sin(angle) + up * Math.cos(angle),
			}
		}).filter(({ x: cornerX, y: cornerY }) => Number.isFinite(cornerX) && Number.isFinite(cornerY))
	}

	/**
	 * @param {object} holder - The parsed file, or a block of it
	 * @param {object} dxf - The parsed file
	 * @return {boolean} Whether anything in it covers what is below it
	 */
	tdvCovers(holder, dxf) {
		if (!this.tdvCovering.has(holder)) {
			// So that a block placed in itself ends here
			this.tdvCovering.set(holder, false)
			const inDimension = DIMENSION_BLOCK.test(holder.name ?? '')
			this.tdvCovering.set(holder, (holder.entities ?? []).some((entity) => {
				switch (entity.type) {
				case 'WIPEOUT':
					return true
				case 'HATCH':
					return Boolean(entity.isSolid)
				case 'SOLID':
					return !inDimension
				case 'LWPOLYLINE':
				case 'POLYLINE':
					return hasWidth(entity)
				case 'INSERT':
				case 'DIMENSION': {
					const block = dxf.blocks?.[entity.name ?? entity.block]
					return Boolean(block) && this.tdvCovers(block, dxf)
				}
				default:
					return false
				}
			}))
		}
		return this.tdvCovering.get(holder)
	}

	/**
	 * What an entity is drawn as, its text marked; and masks, which dxf-viewer doesn't know.
	 *
	 * @param {object} entity - The entity
	 * @param {?object} blockCtx - The block it is in
	 * @return {object[]} What it is drawn as
	 */
	_DecomposeDxfEntity(entity, blockCtx) {
		if (entity.type === 'WIPEOUT') {
			return [...this.tdvMask(entity, blockCtx)]
		}
		if (entity.type === 'POINT' && !blockCtx) {
			// One shown as a shape is put in its batch at once
			this.tdvIsText = false
			this.tdvOpacity = 1
			this.tdvPlace([entity.position], null, (levels) => levels.addBox([entity.position]))
		}
		const drawn = super._DecomposeDxfEntity(entity, blockCtx)
		if (TEXTS.has(entity.type) || (entity.type === 'SOLID' && blockCtx?.blockPath.some((name) => DIMENSION_BLOCK.test(name)))) {
			drawn.forEach((one) => { one.tdvIsText = one.type === Entity.Type.TRIANGLES })
		} else if (entity.type === '3DFACE' || entity.isPolyfaceMesh || entity.is3dPolygonMesh) {
			// CAD draws the edges of these
			drawn.forEach((one) => { one.tdvIsFace = true })
		} else if (FILLS.has(entity.type)) {
			const opacity = this.tdvOpacityOf(entity, blockCtx)
			drawn.forEach((one) => { one.tdvOpacity = one.type === Entity.Type.TRIANGLES ? opacity : 1 })
		}
		return drawn
	}

	/**
	 * @param {object} entity - The WIPEOUT entity
	 * @param {?object} blockCtx - The block it is in
	 * @yields {object} The area it covers
	 */
	* tdvMask(entity, blockCtx) {
		const vertices = entity.corners
		// As the graphics card will hold them, or one far out of its range would be drawn nowhere
		const indices = vertices.every(({ x, y }) => Number.isFinite(Math.fround(x)) && Number.isFinite(Math.fround(y))) ? earcut(vertices.flatMap(({ x, y }) => [x, y])) : []
		if (indices.length > 0) {
			yield new Entity({ type: Entity.Type.TRIANGLES, vertices, indices, layer: this._GetEntityLayer(entity, blockCtx), color: BACKGROUND })
		}
	}

	/**
	 * Find the level of what is about to be put in its batch.
	 *
	 * @param {object} what - What it is
	 * @param {boolean} what.covers - Whether it covers what is below it
	 * @param {?number} what.color - Its colour
	 * @param {number} [what.depth] - The levels it has itself
	 * @param {?object} blockCtx - The block it is in
	 * @param {function(Levels): void} collect - Tells the cells it is in
	 */
	tdvPlace({ covers = false, color = null, depth = 0 }, blockCtx, collect) {
		const levels = this.tdvLevelsOf(blockCtx?.name ?? null)
		if (!levels) {
			this.tdvLevel = 0
			return
		}
		levels.begin()
		collect(levels)
		this.tdvLevel = levels.place(covers, color, depth)
	}

	/**
	 * @param {object} entity - A line, points or triangles
	 * @param {?object} blockCtx - The block it is in
	 */
	_ProcessEntity(entity, blockCtx = null) {
		const isArea = entity.type === Entity.Type.TRIANGLES
		this.tdvIsText = Boolean(entity.tdvIsText)
		this.tdvOpacity = entity.tdvOpacity ?? 1
		this.tdvPlace({ covers: isArea && !entity.tdvIsText && !entity.tdvIsFace, color: entity.color }, blockCtx, (levels) => {
			const at = blockCtx ? entity.vertices.map(({ x, y }) => new Vector2(x, y).applyMatrix3(blockCtx.transform)) : entity.vertices
			if (entity.tdvIsText) {
				levels.addBox(at)
			} else if (isArea) {
				for (let i = 0; i + 2 < entity.indices.length && !levels.overspent; i += 3) {
					levels.addTriangle([at[entity.indices[i]], at[entity.indices[i + 1]], at[entity.indices[i + 2]]])
				}
			} else if (entity.type === Entity.Type.POINTS) {
				at.forEach((point) => levels.addLine(point, point))
			} else {
				const step = entity.type === Entity.Type.LINE_SEGMENTS ? 2 : 1
				for (let i = 1; i < at.length && !levels.overspent; i += step) {
					levels.addLine(at[i - 1], at[i])
				}
				if (entity.shape && at.length > 2) {
					levels.addLine(at[at.length - 1], at[0])
				}
			}
			if (levels.overspent) {
				levels.addBox(at)
			}
		})
		const block = entity.color === BACKGROUND ? blockCtx?.block : null
		const vertices = block?.verticesCount
		if (entity.color === BACKGROUND) {
			this.tdvStartFrom(blockCtx)
		}
		super._ProcessEntity(entity, blockCtx)
		if (block) {
			// They decide whether a block is drawn as copies, which numbers the parts in links
			block.verticesCount = vertices
		}
	}

	/**
	 * An INSERT: in the drawing it is on a level as a whole, and what is in it above that.
	 *
	 * @param {object} entity - The INSERT entity, or what stands for a dimension's
	 * @param {?object} blockCtx - The block it is in
	 */
	_ProcessInsert(entity, blockCtx = null) {
		const block = this.blocks.get(entity.name)
		if (!blockCtx && block?.HasGeometry()) {
			const top = this.tdvCurrent?.name === block.data.name ? this.tdvCurrent.levels.top : this.tdvTops.get(block.data.name)
			const transform = block.InstantiationContext().GetInsertionTransform(entity)
			const { minX, minY, maxX, maxY } = block.bounds
			this.tdvPlace({ covers: top !== undefined, depth: top ?? 0 }, null, (levels) => {
				levels.addBox([[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]].map(([x, y]) => new Vector2(x, y).applyMatrix3(transform)))
			})
			this.tdvIsText = false
			this.tdvOpacity = this.tdvOpacityOf(entity, null)
			if (this.tdvHasMasks) {
				this.tdvStartFrom(null)
			}
		}
		super._ProcessInsert(entity, blockCtx)
	}

	/**
	 * @param {object} blockBatch - The block definition's batch
	 * @param {...*} placing - As LineTypeScene takes them
	 */
	_FlattenBatch(blockBatch, ...placing) {
		const [level, opacity] = [this.tdvLevel, this.tdvOpacity]
		this.tdvLevel = Math.min(level + blockBatch.key.level, MAX_LEVEL)
		this.tdvIsText = blockBatch.key.isText
		this.tdvOpacity = this.tdvOpacityPlaced(blockBatch.key.opacity, placing[0], opacity)
		super._FlattenBatch(blockBatch, ...placing)
		this.tdvLevel = level
		this.tdvOpacity = opacity
	}

	/**
	 * @param {BatchingKey} key - The batch's key
	 * @return {object} The batch, of what is on the same level
	 */
	_GetBatch(key) {
		return super._GetBatch(new LevelKey(key, this.tdvLevel, this.tdvIsText, this.tdvOpacity))
	}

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
