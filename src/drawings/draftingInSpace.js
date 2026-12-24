/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The text, hatches and dimensions of a file that holds a model in space, where they lie in
 * it. Each is laid out as in a drawing, in its own plane, and then put where that plane is.
 */

import { Matrix4, Vector3 } from 'three'

/** Between a layer's name and which plane it is in, in the name it is laid out under. */
const SEPARATOR = '\u0000'

/**
 * @param {object[]} drafting - Text, hatches and dimensions with where they are
 *   (dxfSolidModel.js's `readModel`)
 * @param {object} dxf - The parsed file
 * @param {function(object): Promise<{primitives: object[], lineTypes: Map<string, number[]>}>} layOut - Lays
 *   out a file as a drawing
 * @return {Promise<{primitives: object[], lineTypes: Map<string, number[]>}>} Their points,
 *   lines and triangles, with three coordinates each
 */
export async function draftingInSpace(drafting, dxf, layOut) {
	// All planes in one go: what is in the same one and on the same layer shares a layer of
	// its own, which is all of an entity that comes back with its lines
	const planes = new Map()
	const layers = {}
	const own = dxf.tables?.layer?.layers ?? {}
	const entities = drafting.map(({ entity, layer, color, plane }) => {
		const key = plane.elements.join()
		if (!planes.has(key)) {
			planes.set(key, { plane, name: String(planes.size) })
		}
		const name = layer + SEPARATOR + planes.get(key).name
		layers[name] ??= { ...own[layer], name }
		return { ...entity, layer: name, color, colorIndex: null, extrusionDirection: null, ownerHandle: null }
	})
	const { primitives, lineTypes } = await layOut({
		...dxf,
		entities,
		tables: { ...dxf.tables, layer: { ...dxf.tables?.layer, layers: { ...own, ...layers } } },
	})
	const byName = [...planes.values()].map(({ plane }) => plane)
	const at = new Vector3()
	return {
		lineTypes,
		primitives: primitives.map((primitive) => {
			const [layer, name] = primitive.layer.split(SEPARATOR)
			const vertices = primitive.vertices.map(([x, y]) => at.set(x, y, 0).applyMatrix4(byName[name]).toArray())
			return { ...primitive, layer, vertices, drafting: true }
		}),
	}
}

/**
 * Bring what has no height to the model: a survey's title at 0, 300 m under its terrain,
 * would leave the terrain a speck.
 *
 * @param {object[]} primitives - A model's points, lines and triangles
 * @return {object[]} Them, those of its drafting that are at 0 no lower or higher than the
 *   rest of it
 */
export function broughtToModel(primitives) {
	let [low, high] = [Infinity, -Infinity]
	for (const { vertices } of primitives.filter(({ drafting }) => !drafting)) {
		for (const [, , z] of vertices) {
			low = Math.min(low, z)
			high = Math.max(high, z)
		}
	}
	const height = Math.min(Math.max(0, low), high)
	if (height === 0 || !Number.isFinite(height)) {
		return primitives
	}
	return primitives.map((primitive) => (primitive.drafting && primitive.vertices.every(([, , z]) => z === 0)
		? { ...primitive, vertices: primitive.vertices.map(([x, y]) => [x, y, height]) }
		: primitive))
}

/**
 * An entity of a drawing in the coordinates of its own plane, and that plane.
 *
 * @param {object} entity - A TEXT, MTEXT, ATTRIB, HATCH, DIMENSION without a block, or a
 *   polyline with a width, whose line is drawn already
 * @param {?Matrix4} frame - From its coordinates to the drawing's, null when they are the same
 * @return {?{entity: object, plane: Matrix4}} Both; null when it can't be laid out so
 */
export function inItsPlane(entity, frame) {
	const lifted = (z) => (frame ?? new Matrix4()).clone().multiply(new Matrix4().makeTranslation(0, 0, z ?? 0))
	switch (entity.type) {
	case 'TEXT':
	case 'ATTRIB':
		return { entity, plane: lifted(entity.startPoint?.z) }
	case 'HATCH':
		return { entity, plane: lifted(entity.elevation) }
	case 'MTEXT': {
		if (!frame) {
			return { entity, plane: lifted(entity.position?.z) }
		}
		// Unlike the others, its place and direction are in the drawing's coordinates
		const back = frame.clone().invert()
		const moved = (p) => p && new Vector3(p.x, p.y, p.z ?? 0).applyMatrix4(back)
		const position = moved(entity.position)
		return { entity: { ...entity, position, direction: moved(entity.direction) }, plane: lifted(position?.z) }
	}
	case 'DIMENSION':
		// Its points are in the drawing's coordinates, which a tilted one can't be laid out from
		return frame ? null : { entity, plane: lifted(entity.anchorPoint?.z) }
	case 'LWPOLYLINE':
	case 'POLYLINE':
		return { entity: { ...entity, areaOnly: true }, plane: lifted(entity.elevation ?? entity.vertices?.[0]?.z) }
	default:
		return null
	}
}
