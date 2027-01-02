/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which things of a drawing have to be painted before which. Painting them one by one in the
 * file's order takes an object for each; but only a fill over something of another colour
 * needs an order. So each thing is given a level: a fill goes above whatever of another
 * colour it lies on, and a line, text or point on the level of the highest fill below it.
 * Within a level fills are painted first.
 *
 * What lies on what is found with a grid of cells over the drawing. A cell shared by two
 * things that don't touch costs a level, never a wrong picture; and so does a place outside
 * the grid, which counts as its nearest cell.
 */

/** Past this many levels, things share the last one. */
export const MAX_LEVEL = 64

/** The share of a drawing's points that may be strays, at each end of an axis. */
const STRAYS = 0.02

/** Things looked at to place the grid, and points of each. */
const MAX_SAMPLES = 20000
const MAX_POINTS = 8

/** Cells looked at, some tenths of a second's worth, before the grid is made coarser. */
const MAX_WORK = 4000000

/** What a row of cells costs in a triangle, in cells. */
const ROW_WORK = 4

/** How many cells along each axis become one then, and the fewest that are left. */
const COARSER = 4
const MIN_SIZE = 16

/** A cell's colour when what is at its highest level has more than one. */
const MIXED = -100

const isPoint = (value) => Number.isFinite(value?.x) && Number.isFinite(value?.y)

/**
 * @param {object} entity - A parsed DXF entity
 * @return {{x: number, y: number}[]} Some points of it; none of a mask, which can lie anywhere
 */
function pointsOf(entity) {
	const { startPoint, endPoint, position, center, anchorPoint, vertices, points, controlPoints, boundaryLoops } = entity
	const found = [startPoint, endPoint, position, center, anchorPoint].filter(isPoint)
	const add = (list) => {
		if (Array.isArray(list)) {
			for (const point of list) {
				if (isPoint(point)) {
					found.push(point)
				}
			}
		}
	}
	add(vertices)
	add(points)
	add(controlPoints)
	for (const { polyline, edges } of boundaryLoops ?? []) {
		add(polyline?.vertices)
		for (const { start, end } of edges ?? []) {
			add([start, end])
		}
	}
	return found
}

/**
 * @param {object[]} entities - A drawing's entities, or a block's
 * @param {function(object): ?object[]} [cornersOf] - The corners of what an entity places
 * @return {?{x: number, y: number, width: number, height: number}} Where most of it is; null when nothing says
 */
export function boundsOf(entities, cornersOf = () => null) {
	const xs = []
	const ys = []
	const step = Math.max(1, Math.floor(entities.length / MAX_SAMPLES))
	for (let i = 0; i < entities.length; i += step) {
		const points = cornersOf(entities[i]) ?? pointsOf(entities[i])
		// Spread along it, so that one with thousands of points doesn't outweigh the rest
		const every = Math.max(1, points.length / MAX_POINTS)
		for (let at = 0; at < points.length; at += every) {
			const { x, y } = points[Math.floor(at)]
			xs.push(x)
			ys.push(y)
		}
	}
	if (xs.length === 0) {
		return null
	}
	const range = (found) => {
		// Typed, as that sorts numbers without being told how
		const values = Float64Array.from(found).sort()
		const stray = Math.floor(values.length * STRAYS)
		const [low, high] = [values[stray], values[values.length - 1 - stray]]
		const margin = (high - low) * 0.05 || 1
		return [low - margin, high - low + 2 * margin]
	}
	const [x, width] = range(xs)
	const [y, height] = range(ys)
	return { x, y, width, height }
}

/**
 * @param {object[]} entities - A drawing's entities, or a block's
 * @param {function(object): ?object[]} cornersOf - The corners of what an entity places
 * @return {?{x: number, y: number}} A point of the first one that isn't a mask; with only
 *   masks, one amid them, as one of them can lie far from the others; null when nothing says
 */
export function startOf(entities, cornersOf) {
	for (const entity of entities) {
		const [point] = entity.type === 'INSERT' ? cornersOf(entity) ?? [] : pointsOf(entity)
		if (point) {
			return point
		}
	}
	const corners = entities.flatMap((entity) => (entity.type === 'WIPEOUT' ? entity.corners.filter(isPoint) : []))
	const amid = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
	return corners.length > 0 ? { x: amid(corners.map(({ x }) => x)), y: amid(corners.map(({ y }) => y)) } : null
}

/**
 * The levels of a drawing, or of a block.
 */
export class Levels {

	/**
	 * @param {object[]} entities - What it holds
	 * @param {number} size - Cells along each axis
	 * @param {function(object): ?object[]} [cornersOf] - The corners of what an entity places
	 * @param {?Levels} [done] - Others that are no longer needed, whose grid this can have: a
	 *   drawing can have thousands of blocks
	 */
	constructor(entities, size, cornersOf, done = null) {
		const { x, y, width, height } = boundsOf(entities, cornersOf) ?? { x: 0, y: 0, width: 1, height: 1 }
		this.size = size
		this.x = x
		this.y = y
		this.perX = size / width
		this.perY = size / height
		// The highest level in each cell, and its colour: of fills, and of the rest
		const again = done?.size === size
		this.fills = again ? done.fills : { level: new Int16Array(size * size), color: new Int32Array(size * size) }
		this.others = again ? done.others : { level: new Int16Array(size * size), color: new Int32Array(size * size) }
		// No colour counts where there is no level
		this.fills.level.fill(-1)
		this.others.level.fill(-1)
		// The turn each cell was last collected in, which goes on where that of the others ended
		this.seen = again ? done.seen : new Uint32Array(size * size)
		this.turn = again ? done.turn : 0
		this.cells = []
		this.work = 0
		this.workBefore = 0
		/** The highest level given */
		this.top = 0
	}

	/**
	 * Go on with fewer cells, each with what was on top in those it is made of: a drawing with
	 * thousands of fills as large as itself would take too long.
	 */
	coarsen() {
		const size = Math.ceil(this.size / COARSER)
		const merged = ({ level: levels, color: colors }) => {
			const level = new Int16Array(size * size).fill(-1)
			const color = new Int32Array(size * size)
			levels.forEach((value, cell) => {
				const into = Math.floor(Math.floor(cell / this.size) / COARSER) * size + Math.floor((cell % this.size) / COARSER)
				if (value > level[into]) {
					level[into] = value
					color[into] = colors[cell]
				} else if (value === level[into] && color[into] !== colors[cell]) {
					color[into] = MIXED
				}
			})
			return { level, color }
		}
		this.fills = merged(this.fills)
		this.others = merged(this.others)
		this.seen = new Uint32Array(size * size)
		this.perX /= COARSER
		this.perY /= COARSER
		this.size = size
		this.work = 0
	}

	/** Start collecting the cells of the next thing. */
	begin() {
		if (this.work > MAX_WORK && this.size > MIN_SIZE) {
			this.coarsen()
		}
		this.cells.length = 0
		this.turn++
		this.workBefore = this.work
	}

	/** Whether one thing alone has taken so much work that its box has to do. */
	get overspent() {
		return this.work - this.workBefore > MAX_WORK
	}

	/**
	 * @param {number} value - A place along an axis, in cells
	 * @return {number} The cell it is in
	 */
	within(value) {
		return Math.min(this.size - 1, Math.max(0, Math.floor(value)))
	}

	/**
	 * @param {number} minX - A box, in cells
	 * @param {number} minY - Its lower end
	 * @param {number} maxX - Its right end
	 * @param {number} maxY - Its upper end
	 */
	addCells(minX, minY, maxX, maxY) {
		const { size, seen, turn, cells } = this
		const left = this.within(minX)
		const right = this.within(maxX)
		const last = this.within(maxY)
		for (let row = this.within(minY); row <= last; row++) {
			this.work += right - left + 1
			for (let cell = row * size + left, end = row * size + right; cell <= end; cell++) {
				if (seen[cell] !== turn) {
					seen[cell] = turn
					cells.push(cell)
				}
			}
		}
	}

	/**
	 * @param {{x: number, y: number}[]} points - What a box is drawn around
	 */
	addBox(points) {
		let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
		for (const point of points) {
			const x = (point.x - this.x) * this.perX
			const y = (point.y - this.y) * this.perY
			minX = Math.min(minX, x)
			maxX = Math.max(maxX, x)
			minY = Math.min(minY, y)
			maxY = Math.max(maxY, y)
		}
		this.addCells(minX, minY, maxX, maxY)
	}

	/**
	 * @param {{x: number, y: number}} from - Where a line starts
	 * @param {{x: number, y: number}} to - Where it ends
	 */
	addLine(from, to) {
		// What is outside the grid is in its outermost cells: no need to walk there
		const far = this.size + 1
		const isNear = (value) => value >= -1 && value <= far
		const ax = (from.x - this.x) * this.perX
		const ay = (from.y - this.y) * this.perY
		const bx = (to.x - this.x) * this.perX
		const by = (to.y - this.y) * this.perY
		if (!isNear(ax) || !isNear(ay) || !isNear(bx) || !isNear(by)) {
			this.addCells(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))
			return
		}
		const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))
		for (let i = 0; i < steps; i++) {
			const x1 = ax + (bx - ax) * i / steps
			const x2 = ax + (bx - ax) * (i + 1) / steps
			const y1 = ay + (by - ay) * i / steps
			const y2 = ay + (by - ay) * (i + 1) / steps
			this.addCells(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2))
		}
	}

	/**
	 * @param {{x: number, y: number}[]} corners - A triangle
	 */
	addTriangle([a, b, c]) {
		const ax = (a.x - this.x) * this.perX
		const ay = (a.y - this.y) * this.perY
		const bx = (b.x - this.x) * this.perX
		const by = (b.y - this.y) * this.perY
		const cx = (c.x - this.x) * this.perX
		const cy = (c.y - this.y) * this.perY
		const first = this.within(Math.min(ay, by, cy))
		const last = this.within(Math.max(ay, by, cy))
		this.work += ROW_WORK * (last - first + 1)
		// For each row of cells the part of the triangle in it: the reach of its sides there.
		// Plain numbers, as a hatch can have thousands of long triangles
		for (let row = first; row <= last; row++) {
			// The outermost rows go on for ever
			const low = row === 0 ? -Infinity : row
			const high = row === this.size - 1 ? Infinity : row + 1
			let minX = Infinity
			let maxX = -Infinity
			for (let side = 0; side < 3; side++) {
				const x1 = side === 0 ? ax : side === 1 ? bx : cx
				const y1 = side === 0 ? ay : side === 1 ? by : cy
				const x2 = side === 0 ? bx : side === 1 ? cx : ax
				const y2 = side === 0 ? by : side === 1 ? cy : ay
				const bottom = y1 < y2 ? y1 : y2
				const top = y1 < y2 ? y2 : y1
				if (top < low || bottom > high) {
					continue
				}
				const slope = y2 === y1 ? 0 : (x2 - x1) / (y2 - y1)
				const from = y2 === y1 ? x1 : x1 + (Math.max(bottom, low) - y1) * slope
				const to = y2 === y1 ? x2 : x1 + (Math.min(top, high) - y1) * slope
				minX = Math.min(minX, from, to)
				maxX = Math.max(maxX, from, to)
			}
			if (minX <= maxX) {
				this.addCells(minX, row, maxX, row)
			}
		}
	}

	/**
	 * Give what the collected cells hold its level.
	 *
	 * @param {boolean} covers - Whether it is a fill, or has some
	 * @param {?number} color - Its colour; null when it has several
	 * @param {number} [depth] - How many levels it has itself, above the first
	 * @return {number} Its level, the first when it has several
	 */
	place(covers, color, depth = 0) {
		const { fills, others, cells } = this
		const own = color ?? MIXED
		let level = 0
		/** @param {object} what - What is there: it goes above that, unless that is of its own colour */
		const above = ({ level: levels, color: colors }) => {
			for (let i = 0; i < cells.length; i++) {
				const there = levels[cells[i]]
				if (there >= level) {
					level = own !== MIXED && colors[cells[i]] === own ? there : there + 1
				}
			}
		}
		if (covers) {
			above(fills)
			above(others)
		} else {
			for (let i = 0; i < cells.length; i++) {
				level = Math.max(level, fills.level[cells[i]])
			}
		}
		level = Math.min(level, MAX_LEVEL)
		const top = Math.min(level + depth, MAX_LEVEL)
		this.top = Math.max(this.top, top)
		const mark = ({ level: levels, color: colors }) => {
			for (const cell of cells) {
				if (levels[cell] < top) {
					levels[cell] = top
					colors[cell] = own
				} else if (levels[cell] === top && colors[cell] !== own) {
					colors[cell] = MIXED
				}
			}
		}
		if (covers) {
			mark(fills)
		}
		if (!covers || color === null) {
			mark(others)
		}
		return level
	}

}
