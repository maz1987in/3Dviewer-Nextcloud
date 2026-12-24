/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which corners of meshes' open edges were one place before the file was compressed.
 *
 * Draco, and glTF's quantized positions, round each mesh's corners to a grid over that mesh's
 * own box. Where two meshes meet, the one's rim is then up to half a step of each grid away
 * from the other's: much more than the noise the weld joins, and nothing on the model's own
 * scale. Within that distance, corners of different meshes are paired, the nearest first.
 * Never two of one mesh, and never further than half the shortest open edge there, so a
 * corner cannot be taken for the one next to it.
 *
 * Plain module, no DOM and no three.js, so the print-check worker can import it.
 */

// How far rounding to 11 bits, the coarsest in common use, moves a corner: half a step along
// each axis, as a share of the diagonal of its mesh's box
const ROUNDED_SHARE = Math.sqrt(3) / 2 / (2 ** 11 - 1)
// More loose corners than this are cards of foliage and the like, never a solid
const MAX_CORNERS = 200000

/**
 * @param {number} x - A cell's place along x
 * @param {number} y - Along y
 * @param {number} z - Along z
 * @return {number} Its key. Two cells may have the same one: distances are looked at anyway
 */
const cellKey = (x, y, z) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)

/**
 * Pairs of places that may be one, each found once.
 *
 * Places are kept in cells as wide as they may reach, a grid for each power of two, so that
 * a coarse mesh does not make a fine one's corners all neighbours. A place looks among those
 * that reach as far as it does or further.
 *
 * @param {number[]} loose - The places
 * @param {function(number): number[]} at - Where a place is
 * @param {function(number): number} reach - How far it may be from its other, above zero
 * @param {function(number, number, number): void} found - Called with two places and how far
 *   apart they are, no more than either reaches
 */
function eachNear(loose, at, reach, found) {
	const levelOf = (p) => Math.ceil(Math.log2(reach(p)))
	const grids = new Map()
	const following = new Map()
	for (const p of loose) {
		const level = levelOf(p)
		if (!grids.has(level)) {
			grids.set(level, new Map())
		}
		const grid = grids.get(level)
		const width = 2 ** (level + 1)
		const key = cellKey(...at(p).map((value) => Math.floor(value / width)))
		following.set(p, grid.get(key))
		grid.set(key, p)
	}
	for (const p of loose) {
		const from = at(p)
		const own = levelOf(p)
		const r = reach(p)
		for (const [level, grid] of grids) {
			if (level < own) {
				continue
			}
			const width = 2 ** (level + 1)
			const cells = from.map((value) => [...new Set([Math.floor((value - r) / width), Math.floor((value + r) / width)])])
			const keys = new Set(cells[0].flatMap((x) => cells[1].flatMap((y) => cells[2].map((z) => cellKey(x, y, z)))))
			for (const key of keys) {
				for (let q = grid.get(key); q !== undefined; q = following.get(q)) {
					if (level === own && q <= p) {
						continue
					}
					const to = at(q)
					const distance = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
					if (distance <= r && distance <= reach(q)) {
						found(p, q, distance)
					}
				}
			}
		}
	}
}

/**
 * Which places on open edges are one, beyond those that already coincide.
 *
 * Only places on an edge that no other mesh has are moved, so a model whose meshes meet
 * exactly is left as it is.
 *
 * @param {Array<{part: number, ends: number[], length: number}>} edges - The open edges, each
 *   with its mesh, the two places it runs between and its length
 * @param {function(number): number[]} at - Where a place is, xyz
 * @param {function(number): number} diagonalOf - The diagonal of a mesh's box
 * @return {Map<number, number>} Places, to the one each is now at
 */
export function matchRims(edges, at, diagonalOf) {
	const together = new Map()
	edges.forEach(({ ends: [a, b] }) => {
		const key = `${Math.min(a, b)},${Math.max(a, b)}`
		together.set(key, (together.get(key) ?? 0) + 1)
	})
	const loose = new Set()
	edges.forEach(({ ends: [a, b] }) => {
		if (together.get(`${Math.min(a, b)},${Math.max(a, b)}`) === 1) {
			loose.add(a).add(b)
		}
	})
	const joined = new Map()
	if (!loose.size || loose.size > MAX_CORNERS) {
		return joined
	}

	// The meshes at each loose place, half its shortest edge, and how far rounding took it
	const slackOf = new Map()
	const places = new Map([...loose].map((p) => [p, { parts: new Set(), half: Infinity, slack: 0, reach: 0 }]))
	for (const { part, ends, length } of edges) {
		if (!slackOf.has(part)) {
			slackOf.set(part, diagonalOf(part) * ROUNDED_SHARE)
		}
		for (const p of ends) {
			const place = places.get(p)
			if (place) {
				place.parts.add(part)
				place.half = Math.min(place.half, length / 2)
				place.slack = Math.max(place.slack, slackOf.get(part))
			}
		}
	}
	const most = [...slackOf.values()].reduce((a, b) => Math.max(a, b), 0)
	const reaching = [...loose].filter((p) => {
		const place = places.get(p)
		place.reach = Math.min(place.half, place.slack + most)
		return place.reach > 0
	})

	const pairs = []
	eachNear(reaching, at, (p) => places.get(p).reach, (p, q, distance) => {
		if (distance <= places.get(p).slack + places.get(q).slack) {
			pairs.push({ p, q, distance })
		}
	})
	const rootOf = (p) => {
		while (joined.has(p)) {
			p = joined.get(p)
		}
		return p
	}
	pairs.sort((a, b) => a.distance - b.distance)
	for (const { p, q } of pairs) {
		const [a, b] = [rootOf(p), rootOf(q)]
		const [one, other] = [places.get(a), places.get(b)]
		if (a === b || [...one.parts].some((part) => other.parts.has(part))) {
			continue
		}
		// The place on the finer grid is the truer one
		const [stays, goes] = one.slack <= other.slack ? [a, b] : [b, a]
		joined.set(goes, stays)
		places.get(goes).parts.forEach((part) => places.get(stays).parts.add(part))
	}
	return new Map([...joined.keys()].map((p) => [p, rootOf(p)]))
}
