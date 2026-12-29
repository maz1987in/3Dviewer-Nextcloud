/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The order a drawing's entities are painted in: as they come in the file, or as its
 * SORTENTSTABLE objects have it, which is where CAD programs keep "Bring to front".
 */

import { handleOf } from './dxfAnnotations.js'

const TABLE = 'SORTENTSTABLE'

/** The edges of a HATCH that are arcs. */
const ARC_EDGE = 2

/** Fills that one corner is looked up in. */
const MAX_SHARED = 16

/**
 * @param {string} text - A DXF file's groups
 * @return {Map<string, number>} The handle each entity is sorted by, by its own: those that
 *   are in a table. The parser passes the file's OBJECTS section over
 */
export function sortHandles(text) {
	const found = new Map()
	for (let at = text.indexOf(TABLE); at >= 0; at = text.indexOf(TABLE, at + 1)) {
		// An object starts with its name, under a 0; elsewhere the word is the name of a class
		if (!/(?:^|\n)[ \t]*0[ \t]*\r?\n[ \t]*$/.test(text.slice(Math.max(0, at - 16), at))) {
			continue
		}
		const groups = /[ \t]*(\d+)[ \t]*\r?\n([^\r\n]*)(?:\r?\n|$)/y
		groups.lastIndex = text.indexOf('\n', at) + 1
		let entity = null
		for (let group = groups.exec(text); group && group[1] !== '0'; group = groups.exec(text)) {
			if (group[1] === '331') {
				entity = handleOf(group[2])
			} else if (group[1] === '5' && entity) {
				const handle = parseInt(group[2], 16)
				if (Number.isFinite(handle)) {
					found.set(entity, handle)
				}
				entity = null
			}
		}
	}
	return found
}

/**
 * @param {object[]} entities - A drawing's entities, or a block's
 * @param {Map<string, number>} handles - What `sortHandles` found
 * @return {?object[]} Them in the order of the table; null when it has none of them
 */
function sorted(entities, handles) {
	// An entity drawn as several has its handle in each of them, with a mark after it
	const own = (handle) => handleOf(handle).split(':')[0]
	if (handles.size === 0 || !entities.some(({ handle }) => handles.has(own(handle)))) {
		return null
	}
	let last = 0
	const keyed = entities.map((entity) => {
		// An attribute goes with the block it is of, which it comes after; not all files say
		// by their handles whose it is
		const handle = entity.type === 'ATTRIB' ? '' : own(entity.handle)
		const key = handles.get(handle) ?? parseInt(handle, 16)
		// So does one without a handle
		last = Number.isFinite(key) ? key : last
		return { entity, key: last }
	})
	return keyed.sort((a, b) => a.key - b.key).map(({ entity }) => entity)
}

/** A place as a key: the same for coordinates that differ in their last digits. */
const placeKey = (...values) => values.map((value) => (Math.abs(value) < 1e-9 ? 0 : Number(value)).toPrecision(9)).join()

/**
 * @param {object} fill - A HATCH, or a mask
 * @return {string[]} The corners of its outline, and its circles
 */
function cornersOf(fill) {
	if (fill.corners) {
		return fill.corners.map(({ x, y }) => placeKey(x, y))
	}
	return (fill.boundaryLoops ?? []).flatMap(({ polyline, edges }) => {
		const vertices = polyline?.vertices ?? []
		const [a, b] = vertices
		if (vertices.length === 2 && Math.abs(a.bulge) === 1 && Math.abs(b.bulge) === 1) {
			return [placeKey((a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) / 2)]
		}
		return [
			...vertices.map(({ x, y }) => placeKey(x, y)),
			...(edges ?? []).flatMap(({ type, start, end, radius }) => (type === ARC_EDGE
				? [placeKey(start?.x, start?.y, radius)]
				: [start, end].filter(Boolean).map(({ x, y }) => placeKey(x, y)))),
		]
	})
}

/**
 * @param {object} entity - An entity
 * @return {string[]} The same of a line; nothing for what is no outline
 */
function edgeOf(entity) {
	switch (entity.type) {
	case 'CIRCLE':
	case 'ARC':
		return entity.center ? [placeKey(entity.center.x, entity.center.y, entity.radius)] : []
	case 'LINE':
	case 'LWPOLYLINE':
	case 'POLYLINE':
		return (entity.vertices ?? []).map(({ x, y }) => placeKey(x, y))
	default:
		return []
	}
}

/**
 * Put the outline of a fill after it: files without a table often have it before, and half
 * of its line would be covered.
 *
 * @param {object[]} entities - A drawing's entities, or a block's
 * @return {object[]} Them, in that order
 */
function outlinesLast(entities) {
	const fills = new Map()
	entities.forEach((entity, at) => {
		if (entity.type === 'WIPEOUT' || (entity.type === 'HATCH' && entity.isSolid)) {
			for (const corner of new Set(cornersOf(entity))) {
				if (!fills.has(corner)) {
					fills.set(corner, [])
				}
				fills.get(corner).push(at)
			}
		}
	})
	if (fills.size === 0) {
		return entities
	}
	const after = new Map()
	const moved = new Set()
	entities.forEach((entity, at) => {
		const [first, ...rest] = edgeOf(entity).map((corner) => fills.get(corner)?.slice(-MAX_SHARED) ?? [])
		const fill = first?.findLast((one) => one > at && rest.every((others) => others.includes(one)))
		if (fill !== undefined) {
			if (!after.has(fill)) {
				after.set(fill, [])
			}
			after.get(fill).push(entity)
			moved.add(entity)
		}
	})
	return moved.size === 0 ? entities : entities.flatMap((entity, at) => (moved.has(entity) ? [] : [entity, ...after.get(at) ?? []]))
}

/**
 * @param {object} dxf - The parsed file, what `sortHandles` found as its `sortHandles`
 * @return {object} It, with its entities and its blocks' in the order they are painted in
 */
export function inDrawOrder(dxf) {
	const handles = dxf.sortHandles ?? new Map()
	const inOrder = (entities) => sorted(entities, handles) ?? outlinesLast(entities)
	const ordered = (holder) => {
		if (!holder.entities) {
			return holder
		}
		// The model and the sheets have a table each, or none
		const sheets = holder.entities.filter(({ inPaperSpace }) => inPaperSpace)
		const model = sheets.length > 0 ? holder.entities.filter(({ inPaperSpace }) => !inPaperSpace) : holder.entities
		return { ...holder, entities: [...inOrder(model), ...inOrder(sheets)] }
	}
	return { ...ordered(dxf), blocks: Object.fromEntries(Object.entries(dxf.blocks ?? {}).map(([name, block]) => [name, ordered(block)])) }
}
