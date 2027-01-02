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

const NONE = Object.freeze([])

/** Digits that count in a coordinate; what is after them differs from program to program. */
const DIGITS = 9

/** What to multiply by, for numbers from 1 up: a table, as working out a power takes longer than all the rest. */
const TENS = Array.from({ length: DIGITS }, (_, before) => 10 ** (DIGITS - 1 - before))

/**
 * @param {number} value - A coordinate
 * @return {number} It to that many digits. In decimal, as files are written: a fill's corner
 *   and its outline's are often the same number with more and with fewer decimals
 */
function rounded(value) {
	const size = Math.abs(value)
	if (size < 1e-9) {
		return 0
	}
	const before = Math.floor(Math.log10(size))
	const scale = TENS[before] ?? 10 ** (DIGITS - 1 - before)
	return Math.round(value * scale) / scale
}

/**
 * @param {number} x - A corner, or the centre of a circle
 * @param {number} y - Its other coordinate
 * @param {number} radius - The circle's, or -1
 * @return {number} One number for the place, NaN for what is no place. Two places that share
 *   one would be a chance in millions, and an outline is one only when all its corners are a fill's
 */
const placeKey = (x, y, radius) => rounded(x) * 0.8191725133961645 + rounded(y) * 0.6710436067037893 + rounded(radius) * 0.5497004779019703

/**
 * The fills by their corners, and by their circles. Looked up in numbers, as a drawing can
 * have a million corners, and writing each as text takes longer than all the rest.
 */
class FillCorners {

	/** By the key of a place: the fills that have it, by their places in the list of entities */
	places = new Map()

	/**
	 * @param {number} at - A fill's place in the list, not before that of the last one
	 * @param {number} x - A corner of it, or the centre of a circle
	 * @param {number} y - Its other coordinate
	 * @param {number} [radius] - The circle's
	 */
	add(at, x, y, radius = -1) {
		const key = placeKey(x, y, radius)
		if (Number.isNaN(key)) {
			return
		}
		const fills = this.places.get(key)
		if (!fills) {
			this.places.set(key, [at])
		} else if (fills[fills.length - 1] !== at) {
			fills.push(at)
		}
	}

	/**
	 * @param {number} x - A corner of a line, or the centre of a circle
	 * @param {number} y - Its other coordinate
	 * @param {number} [radius] - The circle's
	 * @return {number[]} The last fills that have it too
	 */
	of(x, y, radius = -1) {
		const fills = this.places.get(placeKey(x, y, radius)) ?? NONE
		return fills.length > MAX_SHARED ? fills.slice(-MAX_SHARED) : fills
	}

	/**
	 * @param {object} fill - A HATCH, or a mask
	 * @param {number} at - Its place in the list
	 */
	addFill(fill, at) {
		if (fill.corners) {
			fill.corners.forEach(({ x, y }) => this.add(at, x, y))
			return
		}
		for (const { polyline, edges } of fill.boundaryLoops ?? []) {
			const vertices = polyline?.vertices ?? []
			const [a, b] = vertices
			if (vertices.length === 2 && Math.abs(a.bulge) === 1 && Math.abs(b.bulge) === 1) {
				this.add(at, (a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(a.x - b.x, a.y - b.y) / 2)
				continue
			}
			vertices.forEach(({ x, y }) => this.add(at, x, y))
			for (const { type, start, end, radius } of edges ?? []) {
				if (type === ARC_EDGE) {
					this.add(at, start?.x, start?.y, radius ?? NaN)
				} else {
					[start, end].filter(Boolean).forEach(({ x, y }) => this.add(at, x, y))
				}
			}
		}
	}

	/**
	 * @param {object} entity - An entity
	 * @param {number} at - Its place in the list
	 * @return {number|undefined} The place of the last fill after it that it is an outline of
	 */
	outlinedBy(entity, at) {
		const { type, center, radius } = entity
		if (type === 'CIRCLE' || type === 'ARC') {
			return center ? this.of(center.x, center.y, radius ?? NaN).findLast((fill) => fill > at) : undefined
		}
		if (type !== 'LINE' && type !== 'LWPOLYLINE' && type !== 'POLYLINE') {
			return undefined
		}
		let shared = null
		for (const { x, y } of entity.vertices ?? []) {
			const there = this.of(x, y)
			shared = shared ? shared.filter((fill) => there.includes(fill)) : there.filter((fill) => fill > at)
			// Most lines are no outline, which their first corner tells
			if (shared.length === 0) {
				return undefined
			}
		}
		return shared?.at(-1)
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
	const fills = new FillCorners()
	entities.forEach((entity, at) => {
		if (entity.type === 'WIPEOUT' || (entity.type === 'HATCH' && entity.isSolid)) {
			fills.addFill(entity, at)
		}
	})
	if (fills.places.size === 0) {
		return entities
	}
	const after = new Map()
	const moved = new Set()
	entities.forEach((entity, at) => {
		const fill = fills.outlinedBy(entity, at)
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
