/**
 * Faces painted with a slicer's multi-material brush: `paint_color` on a 3MF's triangles in
 * Bambu Studio and OrcaSlicer, `slic3rpe:mmu_segmentation` in PrusaSlicer. Both write the
 * same code, TriangleSelector's, which also says how a stroke's edge cuts a triangle.
 *
 * Plain module: the thumbnail worker runs it.
 */

import { BufferAttribute, BufferGeometry } from 'three'

/** The most triangles a painted part is cut into: more are drawn whole */
const MOST_TRIANGLES = 1_500_000

/** How often a piece is split again; a stroke's edge takes about ten on a large face */
const MAX_DEPTH = 48

const TRIANGLE = /<triangle\s([^<>]*)>/g
const CODE = /(?:^|\s)(?:paint_color|(?:[\w.-]+:)?mmu_segmentation)\s*=\s*["']([^"']*)["']/

/** Makes one number of two corners'; no mesh in memory has as many as this */
const PAIR = 2 ** 26

/**
 * @typedef {number|{corner: number, pieces: Paint[]}} Paint - The filament a face is painted
 *   with, 0 for its part's own, or how it is split
 */

/**
 * @param {string} text - A 3MF model part's XML
 * @param {number} mesh - Where in it a `<mesh>` begins
 * @return {{count: number, codes: Map<number, string>}} How many triangles the mesh has, and
 *   the codes of those that are painted, by their number
 */
export function readTriangles(text, mesh) {
	const close = text.indexOf('</mesh>', mesh)
	const end = close === -1 ? text.length : close
	const codes = new Map()
	let count = 0
	TRIANGLE.lastIndex = mesh
	for (let match = TRIANGLE.exec(text); match && match.index < end; match = TRIANGLE.exec(text)) {
		const code = CODE.exec(match[1])
		if (code) {
			codes.set(count, code[1])
		}
		count++
	}
	return { count, codes }
}

/**
 * Reads a triangle's code: hexadecimal digits, from the last to the first. The low two bits
 * of a digit are how many sides are split. With none it is a face, and the high two bits are
 * its filament, or 3 for the next digit and 3 more. Otherwise they are the corner the split
 * starts from, and the pieces follow, the last one first.
 *
 * @param {string} code - The code
 * @param {(filament: number) => number} filamentOf - What to paint a filament as
 * @return {?Paint} Null when it is no such code
 */
function decode(code, filamentOf) {
	let at = code.length
	let valid = true
	const nextDigit = () => {
		at--
		const digit = '0123456789abcdef'.indexOf(code.charAt(at).toLowerCase() || '?')
		valid &&= digit !== -1
		return digit
	}
	const read = (depth) => {
		const digit = nextDigit()
		const sides = digit & 3
		const high = digit >> 2
		if (!valid || (sides === 0 && high < 3)) {
			return filamentOf(high)
		}
		if (sides === 0) {
			return filamentOf(nextDigit() + 3)
		}
		if (high === 3 || depth === MAX_DEPTH) {
			valid = false
			return 0
		}
		const pieces = []
		for (let i = sides; i >= 0 && valid; i--) {
			pieces[i] = read(depth + 1)
		}
		const [first] = pieces
		return typeof first === 'number' && pieces.every((piece) => piece === first) ? first : { corner: high, pieces }
	}
	const paint = read(0)
	return valid && at === 0 ? paint : null
}

/**
 * @param {Paint} paint - A triangle's
 * @return {number} How many pieces it is in
 */
function countPieces(paint) {
	return typeof paint === 'number' ? 1 : paint.pieces.reduce((sum, piece) => sum + countPieces(piece), 0)
}

/**
 * @param {Paint} paint - A triangle's
 * @return {number} The filament that covers most of it
 */
function mostlyPaintedWith(paint) {
	const shares = new Map()
	const add = (piece, share) => {
		if (typeof piece === 'number') {
			shares.set(piece, (shares.get(piece) ?? 0) + share)
			return
		}
		const { pieces } = piece
		// In two they are halves and in four quarters; in three, the last is half
		pieces.forEach((one, i) => add(one, share / (pieces.length === 2 || (pieces.length === 3 && i === 2) ? 2 : 4)))
	}
	add(paint, 1)
	return [...shares].reduce((most, one) => (one[1] > most[1] ? one : most))[0]
}

/**
 * Cuts the painted triangles of a mesh where the paint ends, and the triangles beside them at
 * the same places. A corner in the middle of a neighbour's side would leave the mesh open
 * there, and Print check would report a hole that is not in the model.
 *
 * @param {ArrayLike<number>} index - Three corners a triangle
 * @param {Float32Array} positions - xyz of each corner
 * @param {Map<number, Paint>} paints - The painted triangles
 * @param {number} most - The most triangles to make
 * @return {?{corners: number[], filaments: number[], positions: Float32Array}} Null when there
 *   would be more
 */
function cut(index, positions, paints, most) {
	const middles = new Map()
	const added = []
	const corners = []
	const filaments = []
	const known = positions.length / 3
	const pair = (a, b) => (a < b ? a * PAIR + b : b * PAIR + a)
	const coordinate = (corner, axis) => (corner < known ? positions[corner * 3 + axis] : added[(corner - known) * 3 + axis])
	const middle = (a, b) => {
		const key = pair(a, b)
		let found = middles.get(key)
		if (found === undefined) {
			found = known + added.length / 3
			for (let axis = 0; axis < 3; axis++) {
				added.push((coordinate(a, axis) + coordinate(b, axis)) / 2)
			}
			middles.set(key, found)
		}
		return found
	}

	const split = (paint, ...triangle) => {
		if (typeof paint === 'number') {
			corners.push(...triangle)
			filaments.push(paint)
			return
		}
		const { corner, pieces } = paint
		const [a, b, c] = [0, 1, 2].map((i) => triangle[(corner + i) % 3])
		if (pieces.length === 2) {
			const m = middle(b, c)
			split(pieces[0], a, b, m)
			split(pieces[1], m, c, a)
			return
		}
		const ab = middle(a, b)
		const ca = middle(c, a)
		split(pieces[0], a, ab, ca)
		if (pieces.length === 3) {
			split(pieces[1], ab, b, ca)
			split(pieces[2], b, c, ca)
			return
		}
		const bc = middle(b, c)
		split(pieces[1], ab, b, bc)
		split(pieces[2], bc, c, ca)
		split(pieces[3], ab, bc, ca)
	}
	for (let i = 0; i < index.length / 3; i++) {
		split(paints.get(i) ?? 0, index[i * 3], index[i * 3 + 1], index[i * 3 + 2])
	}

	// Every middle is known now: cut each piece that has one on a side from there to the
	// corner across, until none is left
	const closed = { corners: [], filaments: [] }
	const pending = []
	for (let i = 0; i < filaments.length; i++) {
		pending.push(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2])
		while (pending.length > 0) {
			const [a, b, c] = pending.splice(-3)
			let m
			if ((m = middles.get(pair(a, b))) !== undefined) {
				pending.push(a, m, c, m, b, c)
			} else if ((m = middles.get(pair(b, c))) !== undefined) {
				pending.push(a, b, m, a, m, c)
			} else if ((m = middles.get(pair(c, a))) !== undefined) {
				pending.push(a, b, m, m, b, c)
			} else {
				if (closed.filaments.length === most) {
					return null
				}
				closed.corners.push(a, b, c)
				closed.filaments.push(filaments[i])
			}
		}
	}
	const all = new Float32Array(positions.length + added.length)
	all.set(positions)
	all.set(added, positions.length)
	return { ...closed, positions: all }
}

/**
 * A mesh with its painted faces, its triangles in one group for each filament.
 *
 * @param {BufferGeometry} geometry - An indexed mesh; left as it is
 * @param {Map<number, string>} codes - Its painted triangles' codes, by their number
 * @param {object} options - What the codes are of
 * @param {number} options.own - The filament of the part, from 1
 * @param {number} options.filaments - How many the project has
 * @param {number} [options.first] - The number of the mesh's first triangle, for codes that
 *   count from another's
 * @param {number} [options.most] - The most triangles to cut it into
 * @return {?{geometry: BufferGeometry, extruders: number[]}} It and the filament of each
 *   group, from 1; null when nothing on it is in another filament than its own
 */
export function paintGeometry(geometry, codes, { own, filaments, first = 0, most = MOST_TRIANGLES }) {
	const index = geometry.index.array
	const count = index.length / 3
	// What the project has no filament for is drawn in the part's own, as its own is
	const filamentOf = (filament) => (filament > filaments || filament === own ? 0 : filament)
	const paints = new Map()
	let pieces = count
	for (const [number, code] of codes) {
		const triangle = number - first
		const paint = triangle >= 0 && triangle < count ? decode(code, filamentOf) : null
		// Not 0 either: painted in the part's own filament is not painted
		if (paint) {
			paints.set(triangle, paint)
			pieces += countPieces(paint)
		}
	}
	if (paints.size === 0) {
		return null
	}

	const positions = geometry.getAttribute('position').array
	const drawn = (pieces <= most ? cut(index, positions, paints, most) : null) ?? {
		corners: index,
		filaments: Array.from({ length: count }, (_, i) => mostlyPaintedWith(paints.get(i) ?? 0)),
		positions,
	}

	const runs = new Map()
	drawn.filaments.forEach((filament, i) => {
		if (!runs.has(filament)) {
			runs.set(filament, [])
		}
		runs.get(filament).push(drawn.corners[i * 3], drawn.corners[i * 3 + 1], drawn.corners[i * 3 + 2])
	})
	const painted = new BufferGeometry()
	painted.setAttribute('position', new BufferAttribute(drawn.positions, 3))
	const ordered = new Uint32Array(drawn.corners.length)
	let start = 0
	const extruders = [...runs.keys()].sort((a, b) => a - b)
	extruders.forEach((filament, i) => {
		const run = runs.get(filament)
		ordered.set(run, start)
		// In one filament all over, it needs no groups: they are for a list of materials
		if (extruders.length > 1) {
			painted.addGroup(start, run.length, i)
		}
		start += run.length
	})
	painted.setIndex(new BufferAttribute(ordered, 1))
	return { geometry: painted, extruders: extruders.map((filament) => filament || own) }
}
