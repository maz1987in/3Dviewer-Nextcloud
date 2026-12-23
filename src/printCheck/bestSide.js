/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The side to lay a model on for printing: of its larger flat sides and the way it lies, the
 * one with the least overhanging area, by the rule Print check's share uses
 * (`surfaceMeasures.overhangAreas`), and of sides with about as little, the one resting on the
 * most area. Run in the print-check worker on the session's parts.
 */

import { mirrors } from './surfaceMeasures.js'

const DEGREES = 180 / Math.PI

// Triangle directions are binned by this step of both spherical angles
const BIN_STEP_DEG = 5
// The flat sides tried, besides the way the model lies
const SIDES_TRIED = 24
// A side within this of another already tried is the same side
const SAME_SIDE_COS = Math.cos(1 / DEGREES)
// A triangle on the bed facing down within this counts as resting on it
const CONTACT_COS = Math.cos(5 / DEGREES)
// Overhangs within this share of the surface of the least are equal
const EQUAL_OVERHANG_SHARE = 0.005
// The way the model lies keeps a tie when it rests on at least this share of the most
const KEEP_CONTACT_SHARE = 0.99

/**
 * @typedef {object} Triangles
 * @property {Float64Array} vertices - Every finite vertex of every part in the world, 3 per
 *   vertex: they set the bed's height, as they set the model's extent (`extentAlong`)
 * @property {number} vertexCount - How many
 * @property {Uint32Array} corners - Each surface triangle's corners, as vertex numbers, 3 per triangle
 * @property {Float64Array} normals - Each triangle's unit normal, 3 per triangle
 * @property {Float64Array} areas - Each triangle's area
 * @property {number} count - How many triangles
 * @property {number} totalArea - Their area
 */

/**
 * A vertex in the world, as `surfaceMeasures` reads it.
 *
 * @param {ArrayLike<number>} positions - A part's positions
 * @param {number} v - The vertex
 * @param {ArrayLike<number>} e - The part's world matrix, 16 elements
 * @param {Float64Array} out - Where to write xyz
 * @param {number} at - At which offset
 */
function worldPoint(positions, v, e, out, at) {
	const x = positions[v * 3]
	const y = positions[v * 3 + 1]
	const z = positions[v * 3 + 2]
	const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15])
	out[at] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w
	out[at + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w
	out[at + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w
}

/**
 * The parts' vertices and surface triangles in the world, with the triangles' normals and
 * areas, as `overhangAreas` and `extentAlong` take them.
 *
 * @param {Array<{positions: ArrayLike<number>, index: ?ArrayLike<number>, surface: boolean}>} parts - The parts
 * @param {ArrayLike<number>[]} matrices - Each part's world matrix, 16 elements
 * @return {Triangles} The triangles
 */
function trianglesOf(parts, matrices) {
	let allVertices = 0
	let allTriangles = 0
	parts.forEach((part) => {
		allVertices += Math.floor(part.positions.length / 3)
		if (part.surface) {
			allTriangles += Math.ceil((part.index ? part.index.length : part.positions.length / 3) / 3)
		}
	})
	const vertices = new Float64Array(allVertices * 3)
	const corners = new Uint32Array(allTriangles * 3)
	const normals = new Float64Array(allTriangles * 3)
	const areas = new Float64Array(allTriangles)
	const p = new Float64Array(9)
	let vertexCount = 0
	let count = 0
	let totalArea = 0

	parts.forEach((part, i) => {
		const e = matrices[i]
		const outward = mirrors(e) ? -1 : 1
		const { positions, index } = part
		const partVertices = Math.floor(positions.length / 3)
		// Each vertex's number among the finite ones, or -1
		const numbers = new Int32Array(partVertices)
		for (let v = 0; v < partVertices; v++) {
			worldPoint(positions, v, e, vertices, vertexCount * 3)
			const at = vertexCount * 3
			if (Number.isFinite(vertices[at]) && Number.isFinite(vertices[at + 1]) && Number.isFinite(vertices[at + 2])) {
				numbers[v] = vertexCount++
			} else {
				numbers[v] = -1
			}
		}
		if (!part.surface) {
			return
		}
		const triangleCount = (index ? index.length : positions.length / 3) / 3
		for (let t = 0; t < triangleCount; t++) {
			const i0 = t * 3
			const a = index ? index[i0] : i0
			const b = index ? index[i0 + 1] : i0 + 1
			const c = index ? index[i0 + 2] : i0 + 2
			worldPoint(positions, a, e, p, 0)
			worldPoint(positions, b, e, p, 3)
			worldPoint(positions, c, e, p, 6)
			const abx = p[3] - p[0]
			const aby = p[4] - p[1]
			const abz = p[5] - p[2]
			const acx = p[6] - p[0]
			const acy = p[7] - p[1]
			const acz = p[8] - p[2]
			const nx = aby * acz - abz * acy
			const ny = abz * acx - abx * acz
			const nz = abx * acy - aby * acx
			const twiceArea = Math.sqrt(nx * nx + ny * ny + nz * nz)
			// Degenerate, or a broken exporter's NaN: no area, no direction (as overhangAreas)
			if (!(twiceArea > 1e-12) || !Number.isFinite(twiceArea)) {
				continue
			}
			// A finite area has three finite corners, each a vertex of the part
			corners[count * 3] = numbers[a]
			corners[count * 3 + 1] = numbers[b]
			corners[count * 3 + 2] = numbers[c]
			const inverse = outward / twiceArea
			normals[count * 3] = nx * inverse
			normals[count * 3 + 1] = ny * inverse
			normals[count * 3 + 2] = nz * inverse
			areas[count] = twiceArea / 2
			totalArea += twiceArea / 2
			count++
		}
	})
	return { vertices, vertexCount, corners, normals, areas, count, totalArea }
}

/**
 * The model's larger flat sides: its triangles' directions binned by angle and weighted by
 * area, the bins with the most area, each as its mean direction.
 *
 * @param {Triangles} triangles - The triangles
 * @param {number} sides - How many to give
 * @return {number[][]} Unit directions, the most area first
 */
export function flatSides(triangles, sides) {
	const { normals, areas, count } = triangles
	const step = BIN_STEP_DEG / DEGREES
	const poleBin = Math.round(Math.PI / step)
	// Bins of longitude around: +180° and -180° are the same direction, so one bin
	const turnBins = Math.round(2 * Math.PI / step)
	const bins = new Map()
	for (let t = 0; t < count; t++) {
		const x = normals[t * 3]
		const y = normals[t * 3 + 1]
		const z = normals[t * 3 + 2]
		const theta = Math.round(Math.acos(Math.max(-1, Math.min(1, z))) / step)
		// At the poles every longitude is the same direction
		const phi = theta === 0 || theta === poleBin ? 0 : (Math.round(Math.atan2(y, x) / step) + turnBins) % turnBins
		const key = theta * 1000 + phi
		const bin = bins.get(key) ?? { area: 0, x: 0, y: 0, z: 0 }
		const area = areas[t]
		bin.area += area
		bin.x += x * area
		bin.y += y * area
		bin.z += z * area
		bins.set(key, bin)
	}
	return [...bins.values()]
		.sort((a, b) => b.area - a.area)
		.map(({ x, y, z }) => {
			const length = Math.hypot(x, y, z)
			return length > 0 ? [x / length, y / length, z / length] : null
		})
		.filter(Boolean)
		.slice(0, sides)
}

/**
 * The overhang and the area resting on the bed with `down` pointing down, by the rule of
 * `overhangAreas` with `-down` as up.
 *
 * @param {Triangles} triangles - The triangles
 * @param {number[]} down - A unit direction
 * @param {number} thresholdDeg - The overhang angle
 * @param {number} bedEpsilon - How close to the bed counts as on it
 * @return {{overhangArea: number, contactArea: number}} The two areas
 */
function score(triangles, down, thresholdDeg, bedEpsilon) {
	const { vertices, vertexCount, corners, normals, areas, count } = triangles
	const [dx, dy, dz] = down
	// Each vertex's depth along down: its height along up is the negative
	const depths = new Float64Array(vertexCount)
	let deepest = -Infinity
	for (let v = 0; v < vertexCount; v++) {
		const depth = vertices[v * 3] * dx + vertices[v * 3 + 1] * dy + vertices[v * 3 + 2] * dz
		depths[v] = depth
		deepest = Math.max(deepest, depth)
	}
	const onBed = -deepest + bedEpsilon
	let overhangArea = 0
	let contactArea = 0
	for (let t = 0; t < count; t++) {
		const facing = normals[t * 3] * dx + normals[t * 3 + 1] * dy + normals[t * 3 + 2] * dz
		const highest = -Math.min(depths[corners[t * 3]], depths[corners[t * 3 + 1]], depths[corners[t * 3 + 2]])
		if (highest <= onBed) {
			if (facing > CONTACT_COS) {
				contactArea += areas[t]
			}
		} else if (!(facing < 0 || Math.asin(Math.min(1, facing)) * DEGREES <= thresholdDeg)) {
			overhangArea += areas[t]
		}
	}
	return { overhangArea, contactArea }
}

/**
 * The side to lay the model on.
 *
 * @param {Array<{positions: ArrayLike<number>, index: ?ArrayLike<number>, surface: boolean}>} parts - The session's parts
 * @param {object} request - What to measure with
 * @param {ArrayLike<number>[]} request.matrices - Each part's world matrix, with the parts together
 * @param {{up: number[]}} request.axes - The bed's axes
 * @param {number} request.thresholdDeg - The overhang angle
 * @param {number} request.bedEpsilon - How close to the bed counts as on it, in scene units
 * @return {{down: number[], overhangArea: number, contactArea: number, totalArea: number, current: {overhangArea: number, contactArea: number}, better: boolean}}
 *   `down` is the world direction to point at the bed; areas in squared scene units; `better`
 *   whether that is another side than the way the model lies
 */
export function bestSide(parts, { matrices, axes, thresholdDeg, bedEpsilon }) {
	const triangles = trianglesOf(parts, matrices)
	const current = [-axes.up[0], -axes.up[1], -axes.up[2]]
	if (triangles.count === 0) {
		return { down: current, overhangArea: 0, contactArea: 0, totalArea: 0, current: { overhangArea: 0, contactArea: 0 }, better: false }
	}
	// The flat sides, each once; the way the model lies is scored apart, so a side a little
	// off it, a base lifted at one edge, is tried as well
	const sides = []
	for (const side of flatSides(triangles, SIDES_TRIED)) {
		if (!sides.some((other) => other[0] * side[0] + other[1] * side[1] + other[2] * side[2] > SAME_SIDE_COS)) {
			sides.push(side)
		}
	}
	const now = { down: current, ...score(triangles, current, thresholdDeg, bedEpsilon) }
	// A side is only taken if the card will then show no more overhang than now
	const allowed = [now, ...sides
		.map((down) => ({ down, ...score(triangles, down, thresholdDeg, bedEpsilon) }))
		.filter((s) => s.overhangArea <= now.overhangArea)]

	const least = Math.min(...allowed.map((s) => s.overhangArea))
	const equal = allowed.filter((s) => s.overhangArea <= least + EQUAL_OVERHANG_SHARE * triangles.totalArea)
	let chosen = equal.reduce((best, s) => (s.contactArea > best.contactArea ? s : best))
	if (equal.includes(now) && now.contactArea >= chosen.contactArea * KEEP_CONTACT_SHARE) {
		chosen = now
	}
	return {
		down: chosen.down,
		overhangArea: chosen.overhangArea,
		contactArea: chosen.contactArea,
		totalArea: triangles.totalArea,
		current: { overhangArea: now.overhangArea, contactArea: now.contactArea },
		better: chosen !== now,
	}
}
