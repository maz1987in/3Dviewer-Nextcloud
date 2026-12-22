/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The centres of a drawing's circles and arcs, for measuring to: the middle of a hole, the
 * centre a fillet turns about. dxf-viewer hands every curve over as a run of straight
 * segments, a circle as a closed one, and leaves no word of what it was. A curve is told
 * by its shape: segments of one length, each turning the same small way from the last,
 * their ends all as far from one point. A circle in a block placed at a slant, or a
 * fillet inside a polyline, is found as well; an ellipse, whose segments differ, is not.
 */

/**
 * @typedef {object} DrawnCurves
 * @property {Float32Array} centres - The centres of the curves, three coordinates each, in
 *   the lines' own space
 * @property {Uint8Array} inner - For each vertex of the lines' geometry, 1 where it is
 *   inside a curve: a point of its drawing, no end of anything, so no click snaps to it
 */

/** What was found for each object of a drawing's lines: beside it, not in its userData, which an export writes out and a clone copies through JSON */
const recorded = new WeakMap()

/**
 * @param {THREE.Object3D} lines - Some of a drawing's lines
 * @param {DrawnCurves} curves - The curves they follow
 */
export const recordCurves = (lines, curves) => recorded.set(lines, curves)

/**
 * @param {THREE.Object3D} lines - Some of a drawing's lines
 * @return {?DrawnCurves} The curves they follow; null for none
 */
export const curvesOf = (lines) => recorded.get(lines) ?? null

/** The fewest segments a curve is drawn with here; fewer could be any corner's bevels */
const MIN_SEGMENTS = 4

/**
 * How far one segment of a curve turns from the last. dxf-viewer draws a curve 5° a
 * segment, and a full circle in 16 at least, so 22.5°; a polygon of few sides turns more,
 * and noise on a straight line turns less.
 */
const MIN_TURN = 0.5 * Math.PI / 180
const MAX_TURN = 25 * Math.PI / 180

/** How much one segment's length, or one end's distance from the centre, may differ, as a part of it */
const RELATIVE = 1e-3

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0)]
const add = (a, b) => [a[0] + b[0], a[1] + b[1], (a[2] ?? 0) + (b[2] ?? 0)]
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const length = (a) => Math.sqrt(dot(a, a))

/**
 * @param {number[]} a - A point
 * @param {number[]} b - Another
 * @param {number[]} c - A third, not in line with them
 * @return {?{centre: number[], radius: number, normal: number[]}} The circle through them;
 *   null when they are in line
 */
export function circleThrough(a, b, c) {
	const ab = sub(b, a)
	const ac = sub(c, a)
	const normal = cross(ab, ac)
	const area = dot(normal, normal)
	if (area === 0) {
		return null
	}
	const offset = scale(add(scale(cross(normal, ab), dot(ac, ac)), scale(cross(ac, normal), dot(ab, ab))), 1 / (2 * area))
	return { centre: add(a, offset), radius: length(offset), normal: scale(normal, 1 / Math.sqrt(area)) }
}

/**
 * @param {number[][]} run - A line's vertices
 * @param {number} start - The first of a stretch
 * @param {number} end - Its last
 * @param {number} tolerance - How far a point may be off, in the drawing's units
 * @return {?number[]} The centre of the curve the stretch follows; null when it follows none
 */
function centreOf(run, start, end, tolerance) {
	const span = end - start
	const circle = circleThrough(run[start], run[start + Math.floor(span / 3)], run[start + Math.floor(2 * span / 3)])
	if (!circle) {
		return null
	}
	const { centre: [x, y, z], radius, normal: [nx, ny, nz] } = circle
	const off = RELATIVE * radius + tolerance
	for (let i = start; i <= end; i++) {
		const ax = run[i][0] - x
		const ay = run[i][1] - y
		const az = (run[i][2] ?? 0) - z
		if (Math.abs(Math.sqrt(ax * ax + ay * ay + az * az) - radius) > off || Math.abs(ax * nx + ay * ny + az * nz) > off) {
			return null
		}
	}
	return circle.centre
}

/**
 * @param {number[][]} run - A line's vertices
 * @param {number} tolerance - How far a point may be off, in the drawing's units: the
 *   vertices come as 32-bit numbers, from a point of dxf-viewer's own
 * @return {{start: number, end: number, centre: number[], closed: boolean}[]} The curves it
 *   follows: their first and last vertex, their centre in three coordinates, and whether it
 *   goes all the way round, as a circle does, so that its first vertex is no end either
 */
export function curvesInRun(run, tolerance) {
	const curves = []
	if (run.length <= MIN_SEGMENTS) {
		return curves
	}
	// Each segment once, as numbers: a large drawing has a million of them
	const count = run.length - 1
	const dx = new Float64Array(count)
	const dy = new Float64Array(count)
	const dz = new Float64Array(count)
	const size = new Float64Array(count)
	for (let i = 0; i < count; i++) {
		dx[i] = run[i + 1][0] - run[i][0]
		dy[i] = run[i + 1][1] - run[i][1]
		dz[i] = (run[i + 1][2] ?? 0) - (run[i][2] ?? 0)
		size[i] = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i] + dz[i] * dz[i])
	}
	const least = Math.sin(MIN_TURN)
	const most = Math.sin(MAX_TURN)
	let start = 0
	while (start + MIN_SEGMENTS <= count) {
		const length0 = size[start]
		// The way the first turn goes, which every other must go too
		let tx = 0
		let ty = 0
		let tz = 0
		let end = start + 1
		for (; end < count; end++) {
			const a = end - 1
			const cx = dy[a] * dz[end] - dz[a] * dy[end]
			const cy = dz[a] * dx[end] - dx[a] * dz[end]
			const cz = dx[a] * dy[end] - dy[a] * dx[end]
			const sine = Math.sqrt(cx * cx + cy * cy + cz * cz) / (size[a] * size[end])
			const fits = Math.abs(size[end] - length0) <= RELATIVE * length0 + tolerance
				&& sine >= least && sine <= most
				&& dx[a] * dx[end] + dy[a] * dy[end] + dz[a] * dz[end] > 0
				&& (end === start + 1 || cx * tx + cy * ty + cz * tz > 0)
			if (!fits) {
				break
			}
			if (end === start + 1) {
				tx = cx
				ty = cy
				tz = cz
			}
		}
		// `end` is the last vertex of the stretch
		const centre = end - start >= MIN_SEGMENTS ? centreOf(run, start, end, tolerance) : null
		if (centre) {
			const [a, b] = [run[start], run[end]]
			const closed = start === 0 && end === count
				&& Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0)) <= tolerance
			curves.push({ start, end, centre, closed })
		}
		// The vertex a stretch ends at may begin the next
		start = Math.max(end, start + 1)
	}
	return curves
}

/**
 * @param {number[][]} run - A line's vertices
 * @param {number} tolerance - How far a point may be off, in the drawing's units
 * @return {number[][]} The centres of the curves it follows
 */
export const centresInRun = (run, tolerance) => curvesInRun(run, tolerance).map(({ centre }) => centre)

/**
 * The curves of a drawing's lines, as they are laid out in one geometry: two vertices for
 * each segment, run after run (buildDrawing.js `coordinates`).
 *
 * @param {number[][][]} runs - The lines, by their vertices
 * @param {number} tolerance - How far a point may be off, in the drawing's units
 * @return {{centres: number[][], inner: ?Uint8Array}} The centres of their curves, each
 *   once; and the geometry's vertices inside a curve, null when there is no curve
 */
export function drawingCurves(runs, tolerance) {
	const found = new Map()
	const grid = Math.max(tolerance * 10, Number.MIN_VALUE)
	let inner = null
	let offset = 0
	const total = runs.reduce((sum, run) => sum + Math.max(run.length - 1, 0), 0)
	for (const run of runs) {
		for (const { start, end, centre, closed } of curvesInRun(run, tolerance)) {
			found.set(centre.map((value) => Math.round(value / grid)).join(','), centre)
			inner ??= new Uint8Array(2 * total)
			// A vertex k ends segment k - 1 and starts segment k
			for (let k = closed ? start : start + 1; k <= (closed ? end : end - 1); k++) {
				if (k > 0) {
					inner[2 * (offset + k - 1) + 1] = 1
				}
				if (k < run.length - 1) {
					inner[2 * (offset + k)] = 1
				}
			}
		}
		offset += Math.max(run.length - 1, 0)
	}
	return { centres: [...found.values()], inner }
}

/**
 * @param {number[][][]} runs - A drawing's lines, by their vertices
 * @param {number} tolerance - How far a point may be off, in the drawing's units
 * @return {number[][]} The centres of the curves they follow, each once
 */
export const curveCentres = (runs, tolerance) => drawingCurves(runs, tolerance).centres
