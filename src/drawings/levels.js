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

/** Points looked at to place the grid. */
const MAX_SAMPLES = 20000

/** Cells looked at, some tenths of a second's worth, before the grid is made coarser. */
const MAX_WORK = 4000000

/** How many cells along each axis become one then, and the fewest that are left. */
const COARSER = 4
const MIN_SIZE = 16

/** A cell's colour when what is at its highest level has more than one. */
const MIXED = -100

const isPoint = (value) => Number.isFinite(value?.x) && Number.isFinite(value?.y)

/**
 * @param {object} entity - A parsed DXF entity
 * @yields {{x: number, y: number}} Some points of it
 */
function* pointsOf(entity) {
	const { startPoint, endPoint, position, center, anchorPoint, vertices, points, corners, controlPoints, boundaryLoops } = entity
	yield* [startPoint, endPoint, position, center, anchorPoint].filter(isPoint)
	yield* [vertices, points, corners, controlPoints].flatMap((list) => (Array.isArray(list) ? list.filter(isPoint) : []))
	for (const { polyline, edges } of boundaryLoops ?? []) {
		yield* (polyline?.vertices ?? []).filter(isPoint)
		yield* (edges ?? []).flatMap(({ start, end }) => [start, end].filter(isPoint))
	}
}

/**
 * @param {object[]} entities - A drawing's entities, or a block's
 * @return {{x: number, y: number, width: number, height: number}} Where most of it is
 */
function boundsOf(entities) {
	const xs = []
	const ys = []
	const step = Math.max(1, Math.floor(entities.length / MAX_SAMPLES))
	for (let i = 0; i < entities.length && xs.length < 4 * MAX_SAMPLES; i += step) {
		for (const { x, y } of pointsOf(entities[i])) {
			xs.push(x)
			ys.push(y)
		}
	}
	const range = (values) => {
		values.sort((a, b) => a - b)
		const stray = Math.floor(values.length * STRAYS)
		const [low, high] = [values[stray] ?? 0, values[values.length - 1 - stray] ?? 0]
		const margin = (high - low) * 0.05 || 1
		return [low - margin, high - low + 2 * margin]
	}
	const [x, width] = range(xs)
	const [y, height] = range(ys)
	return { x, y, width, height }
}

/**
 * The levels of a drawing, or of a block.
 */
export class Levels {

	/**
	 * @param {object[]} entities - What it holds
	 * @param {number} size - Cells along each axis
	 */
	constructor(entities, size) {
		const { x, y, width, height } = boundsOf(entities)
		this.size = size
		this.x = x
		this.y = y
		this.perX = size / width
		this.perY = size / height
		// The highest level in each cell, and its colour: of fills, and of the rest
		this.fills = { level: new Int16Array(size * size).fill(-1), color: new Int32Array(size * size) }
		this.others = { level: new Int16Array(size * size).fill(-1), color: new Int32Array(size * size) }
		this.seen = new Uint32Array(size * size)
		this.turn = 0
		this.cells = []
		this.work = 0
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
		const [left, right] = [this.within(minX), this.within(maxX)]
		for (let row = this.within(minY), last = this.within(maxY); row <= last; row++) {
			for (let cell = row * this.size + left, end = row * this.size + right; cell <= end; cell++) {
				if (this.seen[cell] !== this.turn) {
					this.seen[cell] = this.turn
					this.cells.push(cell)
				}
			}
		}
	}

	/**
	 * @param {{x: number, y: number}[]} points - What a box is drawn around
	 */
	addBox(points) {
		const [xs, ys] = [points.map(({ x }) => (x - this.x) * this.perX), points.map(({ y }) => (y - this.y) * this.perY)]
		const ends = (values) => values.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity])
		const [[minX, maxX], [minY, maxY]] = [ends(xs), ends(ys)]
		this.addCells(minX, minY, maxX, maxY)
	}

	/**
	 * @param {{x: number, y: number}} from - Where a line starts
	 * @param {{x: number, y: number}} to - Where it ends
	 */
	addLine(from, to) {
		// What is outside the grid is in its outermost cells: no need to walk there
		const near = (value) => Math.min(this.size + 1, Math.max(-1, value))
		const [ax, ay] = [(from.x - this.x) * this.perX, (from.y - this.y) * this.perY]
		const [bx, by] = [(to.x - this.x) * this.perX, (to.y - this.y) * this.perY]
		if (near(ax) !== ax || near(ay) !== ay || near(bx) !== bx || near(by) !== by) {
			this.addCells(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))
			return
		}
		const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))
		for (let i = 0; i < steps; i++) {
			const [x1, x2] = [ax + (bx - ax) * i / steps, ax + (bx - ax) * (i + 1) / steps]
			const [y1, y2] = [ay + (by - ay) * i / steps, ay + (by - ay) * (i + 1) / steps]
			this.addCells(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2))
		}
	}

	/**
	 * @param {{x: number, y: number}[]} corners - A triangle
	 */
	addTriangle(corners) {
		const points = corners.map(({ x, y }) => ({ x: (x - this.x) * this.perX, y: (y - this.y) * this.perY }))
		const ys = points.map(({ y }) => y)
		const [first, last] = [this.within(Math.min(...ys)), this.within(Math.max(...ys))]
		for (let row = first; row <= last; row++) {
			// Its part in this row of cells; the outermost rows go on for ever
			const [low, high] = [row === 0 ? -Infinity : row, row === this.size - 1 ? Infinity : row + 1]
			let [minX, maxX] = [Infinity, -Infinity]
			const reach = (x) => {
				minX = Math.min(minX, x)
				maxX = Math.max(maxX, x)
			}
			points.forEach((a, i) => {
				const b = points[(i + 1) % 3]
				if (a.y >= low && a.y <= high) {
					reach(a.x)
				}
				for (const edge of [low, high]) {
					if ((a.y < edge) !== (b.y < edge) && Number.isFinite(edge)) {
						reach(a.x + (b.x - a.x) * (edge - a.y) / (b.y - a.y))
					}
				}
			})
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
		this.work += cells.length
		const own = color ?? MIXED
		let level = 0
		for (const cell of cells) {
			if (!covers) {
				level = Math.max(level, fills.level[cell])
				continue
			}
			for (const { level: levels, color: colors } of [fills, others]) {
				if (levels[cell] >= 0) {
					level = Math.max(level, levels[cell] + (own !== MIXED && colors[cell] === own ? 0 : 1))
				}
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
