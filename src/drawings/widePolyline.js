/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The area of a polyline with a width, in the drawing's units: an arrowhead tapering to
 * nothing, a donut, a thick border. Each segment is a strip as wide at its ends as the file
 * says, mitred to the next where the two are as wide as each other.
 */

/** A corner is cut off, not mitred, where the mitre would reach this many half widths out. */
const MITRE_LIMIT = 4

/** Dashes past which a line is filled whole. */
const MAX_DASHES = 20000

/**
 * @param {object} polyline - A POLYLINE or LWPOLYLINE entity
 * @return {boolean} Whether any of it has a width
 */
export const hasWidth = (polyline) => [polyline, ...polyline.vertices ?? []].some(({ width, startWidth, endWidth }) => width > 0 || startWidth > 0 || endWidth > 0)

/**
 * @typedef {object} Strip
 * @property {{x: number, y: number}} a - Where it starts
 * @property {{x: number, y: number}} b - Where it ends
 * @property {number} from - Half its width there
 * @property {number} to - Half its width at its end
 */

/**
 * The strip's direction, and its corners before any mitre.
 *
 * @param {Strip} strip - A strip
 * @return {object} It, with its length, the unit vector to its left, and its corners
 */
function measured(strip) {
	const { a, b, from, to } = strip
	const length = Math.hypot(b.x - a.x, b.y - a.y)
	const nx = -(b.y - a.y) / length
	const ny = (b.x - a.x) / length
	const beside = (p, d) => ({ x: p.x + nx * d, y: p.y + ny * d })
	return { ...strip, length, nx, ny, corners: [beside(a, from), beside(a, -from), beside(b, to), beside(b, -to)] }
}

/**
 * The parts of a strip its dashes cover, as shares of its length.
 *
 * @param {number[]} pattern - Lengths of dashes, above zero, and of gaps, below
 * @param {number} start - How far along the line the strip starts
 * @param {number} length - Its length
 * @return {number[][]} The start and end of each part
 */
function dashesOf(pattern, start, length) {
	const period = pattern.reduce((sum, part) => sum + Math.abs(part), 0)
	const parts = []
	for (let at = Math.floor(start / period) * period; at < start + length;) {
		for (const part of pattern) {
			const next = at + Math.abs(part)
			const [low, high] = [Math.max(at, start), Math.min(next, start + length)]
			if (part > 0 && high > low) {
				parts.push([(low - start) / length, (high - start) / length])
			}
			at = next
		}
	}
	return parts
}

/**
 * @param {Strip[]} strips - A polyline's segments, in order
 * @param {object} [options] - How they are joined
 * @param {boolean} [options.closed] - Whether the last is joined to the first
 * @param {?number[]} [options.pattern] - The dashes and gaps of its line type
 * @param {boolean} [options.restart] - Whether every segment starts the pattern again
 * @return {{vertices: {x: number, y: number}[], indices: number[]}} Its triangles; none where
 *   it has no width
 */
export function wideArea(strips, { closed = false, pattern = null, restart = false } = {}) {
	const vertices = []
	const indices = []
	const put = (...corners) => {
		for (let i = 2; i < corners.length; i++) {
			indices.push(vertices.length, vertices.length + i - 1, vertices.length + i)
		}
		vertices.push(...corners)
	}
	const sound = strips.filter(({ a, b }) => a.x !== b.x || a.y !== b.y).map(measured)
	const total = sound.reduce((sum, { length }) => sum + length, 0)
	const period = pattern?.reduce((sum, part) => sum + Math.abs(part), 0) ?? 0
	const dashes = period > 0 && total / period * pattern.length <= MAX_DASHES ? pattern : null

	const joins = []
	for (let i = 0; i < (closed && sound.length > 1 ? sound.length : sound.length - 1); i++) {
		const one = sound[i]
		const two = sound[(i + 1) % sound.length]
		if (!(one.to > 0 && two.from > 0)) {
			continue
		}
		const cosine = 1 + one.nx * two.nx + one.ny * two.ny
		const same = Math.abs(one.to - two.from) <= 1e-6 * one.to
		// How far the inside of the turn goes back along each of the two
		const back = one.to * Math.sqrt(Math.max(0, 2 / cosine - 1))
		if (same && cosine > 2 / (MITRE_LIMIT * MITRE_LIMIT) && back <= Math.min(one.length, two.length)) {
			const reach = one.to / cosine
			const x = (one.nx + two.nx) * reach
			const y = (one.ny + two.ny) * reach
			one.corners[2] = two.corners[0] = { x: one.b.x + x, y: one.b.y + y }
			one.corners[3] = two.corners[1] = { x: one.b.x - x, y: one.b.y - y }
		} else {
			joins.push({ one, two })
		}
	}
	for (const { one, two } of joins) {
		put(one.b, one.corners[2], two.corners[0])
		put(one.b, one.corners[3], two.corners[1])
	}

	let start = 0
	for (const { from, to, length, corners: [a, b, c, d] } of sound) {
		if (from > 0 || to > 0) {
			const between = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
			for (const [low, high] of dashes ? dashesOf(dashes, start, length) : [[0, 1]]) {
				put(between(a, c, low), between(b, d, low), between(b, d, high), between(a, c, high))
			}
		}
		start = restart ? 0 : start + length
	}
	return { vertices, indices }
}
