/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The line type each line of a DXF drawing is drawn in: dashed, centre, dotted. dxf-viewer
 * batches geometry by line type, but resolves none (`_GetLineType` answers 0) and drops it
 * when it flattens a block. LineTypeScene resolves it as CAD programs do, and
 * readLineTypedPrimitives reads the scene batch by batch, so that each line carries its own.
 *
 * A line type is a key: the name the LTYPE table gives it, after the scale the entity gives
 * it (`2:DASHED`). Null is continuous. In a block definition, BYLAYER for a line whose layer
 * comes from the INSERT, and BYBLOCK, stay keys of their own until the block is placed.
 */

import { BatchingKey } from 'dxf-viewer/src/BatchingKey.js'
import { DxfScene } from 'dxf-viewer/src/DxfScene.js'
import { SceneReader } from 'dxf-viewer/src/SceneReader.js'

const BY_LAYER = 'BYLAYER'
const BY_BLOCK = 'BYBLOCK'

/**
 * @param {string} name - A line type, or BYLAYER or BYBLOCK
 * @param {number} scale - The entity's line type scale
 * @return {string} Its key
 */
const keyOf = (name, scale) => `${scale}:${name}`

/**
 * @param {string} key - A line type's key
 * @return {{scale: number, name: string}} What it is made of
 */
function parseKey(key) {
	const at = key.indexOf(':')
	return { scale: Number(key.slice(0, at)), name: key.slice(at + 1) }
}

/**
 * @param {object} dxf - The parsed file
 * @return {Map<string, {name: string, pattern: number[]}>} The line types with a pattern, by
 *   their name in capitals
 */
function patternsOf(dxf) {
	const found = new Map()
	for (const { name, pattern } of Object.values(dxf.tables?.lineType?.lineTypes ?? {})) {
		if (typeof name === 'string' && Array.isArray(pattern) && pattern.some((length) => Number.isFinite(length) && length !== 0)
			&& pattern.every(Number.isFinite)) {
			found.set(name.toUpperCase(), { name, pattern })
		}
	}
	return found
}

/**
 * dxf-viewer's scene, with line types.
 */
export class LineTypeScene extends DxfScene {

	/**
	 * @param {object} dxf - The parsed file
	 * @param {?Function[]} fontFetchers - As DxfScene.Build takes them
	 * @return {Promise<void>}
	 */
	async Build(dxf, fontFetchers) {
		this.tdvPatterns = patternsOf(dxf)
		this.tdvLayers = new Map(Object.values(dxf.tables?.layer?.layers ?? {}).map((layer) => [layer.name, layer.lineType]))
		this.tdvScale = Number.isFinite(dxf.header?.$LTSCALE) && dxf.header.$LTSCALE > 0 ? dxf.header.$LTSCALE : 1
		return super.Build(dxf, fontFetchers)
	}

	/**
	 * @param {?string} name - A line type as an entity or a layer names it
	 * @param {number} scale - The entity's line type scale
	 * @return {?string} Its key, or null when it is continuous or not in the file
	 */
	tdvNamed(name, scale) {
		const found = typeof name === 'string' ? this.tdvPatterns.get(name.toUpperCase()) : null
		return found ? keyOf(found.name, scale) : null
	}

	/**
	 * @param {?string} layer - A layer
	 * @param {number} scale - The entity's line type scale
	 * @return {?string} The key of the layer's line type
	 */
	tdvOfLayer(layer, scale) {
		return this.tdvNamed(this.tdvLayers.get(layer), scale)
	}

	/**
	 * @param {object} entity - A raw DXF entity
	 * @param {?object} vertex - A polyline vertex, which has no line type of its own here
	 * @param {?object} blockCtx - The block it is in
	 * @return {?string} Its line type's key
	 */
	_GetLineType(entity, vertex = null, blockCtx = null) {
		const scale = Number.isFinite(entity.lineTypeScale) && entity.lineTypeScale > 0 ? entity.lineTypeScale : 1
		const name = typeof entity.lineType === 'string' ? entity.lineType.toUpperCase() : BY_LAYER
		if (name === BY_BLOCK) {
			// Outside a block, CAD draws it continuous
			return blockCtx ? keyOf(BY_BLOCK, scale) : null
		}
		if (name === BY_LAYER) {
			const layer = this._GetEntityLayer(entity, blockCtx)
			return layer === null ? keyOf(BY_LAYER, scale) : this.tdvOfLayer(layer, scale)
		}
		return this.tdvNamed(name, scale)
	}

	/**
	 * A key from a block definition, placed by an INSERT.
	 *
	 * @param {?string} key - The key in the definition
	 * @param {?string} placed - The INSERT's key
	 * @param {?string} layer - The layer the line is drawn on
	 * @return {?string} The key it is drawn in
	 */
	tdvPlaced(key, placed, layer) {
		// dxf-viewer gives what it makes itself (point shapes, hatches) 0 or null
		if (typeof key !== 'string') {
			return null
		}
		const { name, scale } = parseKey(key)
		if (name === BY_BLOCK) {
			if (typeof placed !== 'string') {
				return null
			}
			const insert = parseKey(placed)
			return keyOf(insert.name, insert.scale * scale)
		}
		if (name === BY_LAYER) {
			return this.tdvOfLayer(layer, scale)
		}
		return key
	}

	/**
	 * Merges a block's batch into the drawing's, in the line type the block placed gives it.
	 * dxf-viewer's own leaves the line type out; the batch it asks for is given it here.
	 *
	 * @param {object} blockBatch - The block definition's batch
	 * @param {?string} layerName - The INSERT's layer
	 * @param {number} blockColor - The INSERT's colour
	 * @param {?string} blockLineType - The INSERT's line type
	 * @param {object} transform - Where it places the block
	 */
	_FlattenBatch(blockBatch, layerName, blockColor, blockLineType, transform) {
		this.tdvFlattening = this.tdvPlaced(blockBatch.key.lineType, blockLineType, layerName ?? blockBatch.key.layerName)
		try {
			super._FlattenBatch(blockBatch, layerName, blockColor, blockLineType, transform)
		} finally {
			this.tdvFlattening = undefined
		}
	}

	/**
	 * @param {BatchingKey} key - The batch's key
	 * @return {object} The batch
	 */
	_GetBatch(key) {
		if (this.tdvFlattening !== undefined) {
			key.lineType = this.tdvFlattening
		}
		return super._GetBatch(key)
	}

	/**
	 * @param {?string} key - A line type's key, placed
	 * @return {?number[]} Its pattern in the drawing's units: a dash for each length above
	 *   zero, a gap for each below, a dot for each zero
	 */
	tdvPattern(key) {
		if (typeof key !== 'string') {
			return null
		}
		const { name, scale } = parseKey(key)
		const found = this.tdvPatterns.get(name.toUpperCase())
		return found ? found.pattern.map((length) => length * scale * this.tdvScale) : null
	}

}

/**
 * @param {BatchingKey} key - A batch's key
 * @return {boolean} Whether it is a batch of a block's definition, which is drawn only where an INSERT places it
 */
function isDefinition(key) {
	return key.blockName !== null && !key.IsInstanced()
}

/**
 * @param {Iterable<object>} primitives - What SceneReader yields
 * @param {?string} lineType - The key they are drawn in
 * @yields {object} Each, with its line type
 */
function* tagged(primitives, lineType) {
	for (const primitive of primitives) {
		yield { ...primitive, lineType: lineType ?? null }
	}
}

/**
 * The scene's points, lines and triangles, as SceneReader reads them, each with the key of
 * its line type: SceneReader is given one batch at a time, and a block's instances one
 * definition batch at a time, so that each comes with its own.
 *
 * @param {LineTypeScene} scene - A built scene
 * @yields {{type: string, layer: ?string, color: number, vertices: number[][], lineType: ?string}}
 *   In the order SceneReader gives them
 */
export function* readLineTypedPrimitives(scene) {
	const data = scene.scene
	const definitions = new Map()
	for (const batch of data.batches) {
		if (isDefinition(batch.key)) {
			definitions.set(batch.key.blockName, [...(definitions.get(batch.key.blockName) ?? []), batch])
		}
	}
	const read = (batches, options = {}) => new SceneReader({ ...data, ...options, batches }).ReadPrimitives()
	for (const batch of data.batches) {
		if (isDefinition(batch.key)) {
			continue
		}
		if (!batch.key.IsInstanced()) {
			yield* tagged(read([batch]), scene.tdvPlaced(batch.key.lineType, null, batch.key.layerName))
			continue
		}
		for (const definition of definitions.get(batch.key.blockName) ?? []) {
			const layer = definition.key.layerName ?? batch.key.layerName
			// The dots of a point shape are the instance batch's own, read once below
			yield* tagged(read([definition, batch], { pointShapeHasDot: false }), scene.tdvPlaced(definition.key.lineType, batch.key.lineType, layer))
		}
		if (batch.key.geometryType === BatchingKey.GeometryType.POINT_INSTANCE && data.pointShapeHasDot) {
			yield* tagged(read([batch]), null)
		}
	}
}
