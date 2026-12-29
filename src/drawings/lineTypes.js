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
 * A line type is a key: a whole number standing for a name in the LTYPE table and the scale
 * it is drawn at. 0 is continuous, as dxf-viewer gives what it draws itself (dimensions,
 * hatches), and keys are numbers because its batches compare them with < and >. In a block
 * definition, BYBLOCK, and BYLAYER for a line on layer 0 or on none, stay keys of their own
 * until the block is placed: they take the INSERT's line type, and its layer's.
 */

import { BatchingKey } from 'dxf-viewer/src/BatchingKey.js'
import { DxfScene } from 'dxf-viewer/src/DxfScene.js'
import { SceneReader } from 'dxf-viewer/src/SceneReader.js'
import { isPattern } from './dashedLines.js'
import { MAX_LEVEL } from './levels.js'

const BY_LAYER = 'BYLAYER'
const BY_BLOCK = 'BYBLOCK'

/**
 * @param {object} dxf - The parsed file
 * @return {Map<string, {name: string, pattern: number[]}>} The line types with a pattern, by
 *   their name in capitals
 */
function patternsOf(dxf) {
	const found = new Map()
	for (const { name, pattern } of Object.values(dxf.tables?.lineType?.lineTypes ?? {})) {
		if (typeof name === 'string' && isPattern(pattern)) {
			found.set(name.toUpperCase(), { name, pattern })
		}
	}
	return found
}

/**
 * @param {number} a - The transform's x axis, x
 * @param {number} b - Its y axis, x
 * @param {number} c - Its x axis, y
 * @param {number} d - Its y axis, y
 * @return {number} How much it scales lengths: the square root of how much it scales areas,
 *   or 1 when it squashes them flat
 */
function scaleOf(a, b, c, d) {
	const scale = Math.sqrt(Math.abs(a * d - b * c))
	return Number.isFinite(scale) && scale > 0 ? scale : 1
}

/**
 * @param {?{elements: number[]}} matrix - A three.js Matrix3, column by column
 * @return {number} How much it scales lengths
 */
const scaleOfMatrix = (matrix) => (matrix ? scaleOf(matrix.elements[0], matrix.elements[3], matrix.elements[1], matrix.elements[4]) : 1)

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
		this.tdvKeys = [null]
		this.tdvIndex = new Map()
		return super.Build(dxf, fontFetchers)
	}

	/**
	 * @param {string} name - A line type in the LTYPE table, or BYLAYER or BYBLOCK
	 * @param {number} scale - What its pattern is scaled by
	 * @return {number} Its key
	 */
	tdvKey(name, scale) {
		const id = `${scale}:${name}`
		let key = this.tdvIndex.get(id)
		if (key === undefined) {
			key = this.tdvKeys.length
			this.tdvKeys.push({ name, scale })
			this.tdvIndex.set(id, key)
		}
		return key
	}

	/**
	 * @param {*} key - A batch's line type
	 * @return {?{name: string, scale: number}} What the key stands for, or null for continuous
	 */
	tdvParts(key) {
		return Number.isInteger(key) && key > 0 ? (this.tdvKeys[key] ?? null) : null
	}

	/**
	 * @param {?string} name - A line type as an entity or a layer names it
	 * @param {number} scale - What its pattern is scaled by
	 * @return {number} Its key, or 0 when it is continuous or not in the file
	 */
	tdvNamed(name, scale) {
		const found = typeof name === 'string' ? this.tdvPatterns.get(name.toUpperCase()) : null
		return found ? this.tdvKey(found.name, scale) : 0
	}

	/**
	 * @param {?string} layer - A layer
	 * @param {number} scale - What its pattern is scaled by
	 * @return {number} The key of the layer's line type
	 */
	tdvOfLayer(layer, scale) {
		return this.tdvNamed(this.tdvLayers.get(layer), scale)
	}

	/**
	 * @param {object} entity - A raw DXF entity
	 * @param {?object} vertex - A polyline vertex, which has no line type of its own here
	 * @param {?object} blockCtx - The block it is in
	 * @return {number} Its line type's key
	 */
	_GetLineType(entity, vertex = null, blockCtx = null) {
		const own = Number.isFinite(entity.lineTypeScale) && entity.lineTypeScale > 0 ? entity.lineTypeScale : 1
		// A block placed inside a block is flattened into it, scaled
		const scale = own * scaleOfMatrix(blockCtx?.transform)
		const name = typeof entity.lineType === 'string' ? entity.lineType.toUpperCase() : BY_LAYER
		if (name === BY_BLOCK) {
			// Outside a block, CAD draws it continuous
			return blockCtx ? this.tdvKey(BY_BLOCK, scale) : 0
		}
		if (name === BY_LAYER) {
			const layer = this._GetEntityLayer(entity, blockCtx)
			// What is on layer 0 in a block is drawn as the layer the block is placed on
			return blockCtx && (layer === null || layer === '0') ? this.tdvKey(BY_LAYER, scale) : this.tdvOfLayer(layer, scale)
		}
		return this.tdvNamed(name, scale)
	}

	/**
	 * A key from a block definition, placed by an INSERT.
	 *
	 * @param {*} key - The key in the definition
	 * @param {*} placed - The INSERT's key
	 * @param {?string} layer - The INSERT's layer
	 * @param {number} scale - How much the INSERT scales the block
	 * @return {number} The key it is drawn in
	 */
	tdvPlaced(key, placed, layer, scale) {
		const parts = this.tdvParts(key)
		if (!parts) {
			return 0
		}
		if (parts.name === BY_BLOCK) {
			const insert = this.tdvParts(placed)
			return insert ? this.tdvKey(insert.name, insert.scale * parts.scale * scale) : 0
		}
		if (parts.name === BY_LAYER) {
			return this.tdvOfLayer(layer, parts.scale * scale)
		}
		return scale === 1 ? key : this.tdvKey(parts.name, parts.scale * scale)
	}

	/**
	 * Merges a block's batch into the drawing's, in the line type the block placed gives it.
	 * dxf-viewer's own leaves the line type out; the batch it asks for is given it here.
	 *
	 * @param {object} blockBatch - The block definition's batch
	 * @param {?string} layerName - The INSERT's layer
	 * @param {number} blockColor - The INSERT's colour
	 * @param {number} blockLineType - The INSERT's line type
	 * @param {object} transform - Where it places the block, a three.js Matrix3
	 */
	_FlattenBatch(blockBatch, layerName, blockColor, blockLineType, transform) {
		this.tdvFlattening = this.tdvPlaced(blockBatch.key.lineType, blockLineType, layerName ?? blockBatch.key.layerName, scaleOfMatrix(transform))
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
	 * @param {*} key - A line type's key, placed
	 * @return {?number[]} Its pattern in the drawing's units: a dash for each length above
	 *   zero, a gap for each below, a dot for each zero
	 */
	tdvPattern(key) {
		const parts = this.tdvParts(key)
		const found = parts && this.tdvPatterns.get(parts.name.toUpperCase())
		return found ? found.pattern.map((length) => length * parts.scale * this.tdvScale) : null
	}

}

/**
 * @param {BatchingKey} key - A batch's key
 * @return {boolean} Whether it is a batch of a block's definition, which is drawn only where
 *   an INSERT places it
 */
function isDefinition(key) {
	return key.blockName !== null && !key.IsInstanced()
}

/**
 * The scene's points, lines and triangles, as SceneReader reads them, each with the key of
 * its line type. One SceneReader is given one batch at a time, and a block's instances one
 * definition batch at a time, and one instance at a time when the definition batch has a
 * line type, so that each comes with its own.
 *
 * @param {LineTypeScene} scene - A built scene
 * @yields {{type: string, layer: ?string, color: number, vertices: number[][], lineType: number, level: (number|undefined), isText: (boolean|undefined), opacity: (number|undefined)}}
 *   In the order SceneReader gives them. The last three are drawingScene.js's, where they are
 *   above 0, true and below 1
 */
export function* readLineTypedPrimitives(scene) {
	const data = scene.scene
	const reader = new SceneReader(data)
	const blocks = reader.blocks

	/**
	 * @param {object} batch - A batch of the scene, as it is stored
	 * @param {Map<string, object[]>} definitions - The block definitions it may place
	 * @param {number} lineType - The key its primitives are drawn in
	 * @param {object} [options] - What to change in the scene for it
	 * @param {?BatchingKey} [placed] - The key of the definition it places
	 * @yields {object} Its primitives
	 */
	function* read(batch, definitions, lineType, options = {}, placed = null) {
		const level = Math.min((batch.key.level ?? 0) + (placed?.level ?? 0), MAX_LEVEL)
		const { isText } = placed ?? batch.key
		const opacity = (placed ? scene.tdvOpacityPlaced?.(placed.opacity, batch.key.layerName, batch.key.opacity) : batch.key.opacity) ?? 1
		reader.scene = { ...data, ...options, batches: [batch] }
		reader.blocks = definitions
		for (const primitive of reader.ReadPrimitives()) {
			primitive.lineType = lineType
			if (level > 0) {
				primitive.level = level
			}
			if (isText) {
				primitive.isText = true
			}
			if (opacity < 1) {
				primitive.opacity = opacity
			}
			yield primitive
		}
	}

	for (const batch of data.batches) {
		if (isDefinition(batch.key)) {
			continue
		}
		if (!batch.key.IsInstanced()) {
			yield* read(batch, blocks, scene.tdvParts(batch.key.lineType) ? batch.key.lineType : 0)
			continue
		}
		const isBlock = batch.key.geometryType === BatchingKey.GeometryType.BLOCK_INSTANCE
		for (const definition of blocks.get(batch.key.blockName) ?? []) {
			const only = new Map([[batch.key.blockName, [definition]]])
			// The dots of a point shape are the instance batch's own, read once below
			const options = { pointShapeHasDot: false }
			const placed = (scale) => scene.tdvPlaced(definition.key.lineType, batch.key.lineType, batch.key.layerName ?? definition.key.layerName, scale)
			if (!isBlock || !scene.tdvParts(definition.key.lineType)) {
				yield* read(batch, only, placed(1), options, definition.key)
				continue
			}
			// Each INSERT scales the pattern by its own scale
			for (let at = 0; at < batch.transformsSize; at += 6) {
				const [a, b, , c, d] = new Float32Array(data.transforms, (batch.transformsOffset + at) * Float32Array.BYTES_PER_ELEMENT, 6)
				yield* read({ ...batch, transformsOffset: batch.transformsOffset + at, transformsSize: 6 }, only, placed(scaleOf(a, b, c, d)), options, definition.key)
			}
		}
		if (batch.key.geometryType === BatchingKey.GeometryType.POINT_INSTANCE && data.pointShapeHasDot) {
			yield* read(batch, new Map(), 0)
		}
	}
}
