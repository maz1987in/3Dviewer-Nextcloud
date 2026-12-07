/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * The side to lay a model on for printing: of its larger flat sides and the way it lies, the
 * one with the least overhanging area, by the rule Print check's share uses
 * (`surfaceMeasures.overhangAreas`), and of sides with about as little, the one resting on the
 * most area. Run in the print-check worker on the session's parts.
 */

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
 * @property {Float32Array} points - Each triangle's corners in the world, 9 per triangle
 * @property {Float32Array} normals - Each triangle's unit normal, 3 per triangle
 * @property {Float64Array} areas - Each triangle's area
 * @property {number} count - How many triangles
 * @property {number} totalArea - Their area
 * @property {Float32Array} others - The points of parts that are not surfaces, which still
 *   set the bed's height as they set the model's extent
 */

/**
 * The surface parts' triangles in the world, with their normals and areas.
 *
 * @param {Array<{positions: ArrayLike<number>, index: ?ArrayLike<number>, surface: boolean}>} parts - The parts
 * @param {ArrayLike<number>[]} matrices - Each part's world matrix, 16 elements
 * @return {Triangles} The triangles
 */
function trianglesOf(parts, matrices) {
	let triangles = 0
	let otherPoints = 0
	parts.forEach((part) => {
		if (part.surface) {
			triangles += Math.floor((part.index ? part.index.length : part.positions.length / 3) / 3)
		} else {
			otherPoints += Math.floor(part.positions.length / 3)
		}
	})
	const points = new Float32Array(triangles * 9)
	const normals = new Float32Array(triangles * 3)
	const areas = new Float64Array(triangles)
	const others = new Float32Array(otherPoints * 3)
	const p = new Float64Array(9)
	let count = 0
	let totalArea = 0
	let other = 0

	parts.forEach((part, i) => {
		const e = matrices[i]
		const { positions, index } = part
		const world = (v, out, at) => {
			const x = positions[v * 3]
			const y = positions[v * 3 + 1]
			const z = positions[v * 3 + 2]
			out[at] = e[0] * x + e[4] * y + e[8] * z + e[12]
			out[at + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
			out[at + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
		}
		if (!part.surface) {
			for (let v = 0; v < positions.length / 3; v++) {
				world(v, others, other * 3)
				other++
			}
			return
		}
		const triangleCount = Math.floor((index ? index.length : positions.length / 3) / 3)
		for (let t = 0; t < triangleCount; t++) {
			const i0 = t * 3
			world(index ? index[i0] : i0, p, 0)
			world(index ? index[i0 + 1] : i0 + 1, p, 3)
			world(index ? index[i0 + 2] : i0 + 2, p, 6)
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
			points.set(p, count * 9)
			normals[count * 3] = nx / twiceArea
			normals[count * 3 + 1] = ny / twiceArea
			normals[count * 3 + 2] = nz / twiceArea
			areas[count] = twiceArea / 2
			totalArea += twiceArea / 2
			count++
		}
	})
	return { points, normals, areas, count, totalArea, others: others.subarray(0, other * 3) }
}

/**
 * The model's larger flat sides: its triangles' directions binned by angle and weighted by
 * area, the bins with the most area, each as its mean direction.
 *
 * @param {Triangles} triangles - The triangles
 * @param {number} sides - How many to give
 * @return {number[][]} Unit directions, the most area first
 */
function flatSides(triangles, sides) {
	const { normals, areas, count } = triangles
	const step = BIN_STEP_DEG / DEGREES
	const poleBin = Math.round(Math.PI / step)
	const bins = new Map()
	for (let t = 0; t < count; t++) {
		const x = normals[t * 3]
		const y = normals[t * 3 + 1]
		const z = normals[t * 3 + 2]
		const theta = Math.round(Math.acos(Math.max(-1, Math.min(1, z))) / step)
		// At the poles every longitude is the same direction
		const phi = theta === 0 || theta === poleBin ? 0 : Math.round(Math.atan2(y, x) / step)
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
 * The overhang and the area resting on the bed with `down` pointing down.
 *
 * @param {Triangles} triangles - The triangles
 * @param {number[]} down - A unit direction
 * @param {number} sinLimit - The sine of the overhang angle
 * @param {number} bedEpsilon - How close to the bed counts as on it
 * @return {{overhangArea: number, contactArea: number}} The two areas
 */
function score(triangles, down, sinLimit, bedEpsilon) {
	const { points, normals, areas, count, others } = triangles
	const [dx, dy, dz] = down
	// Heights along the bed's up, which is -down
	let bed = Infinity
	for (let i = 0; i < count * 9; i += 3) {
		bed = Math.min(bed, -(points[i] * dx + points[i + 1] * dy + points[i + 2] * dz))
	}
	for (let i = 0; i < others.length; i += 3) {
		bed = Math.min(bed, -(others[i] * dx + others[i + 1] * dy + others[i + 2] * dz))
	}
	const onBed = bed + bedEpsilon
	let overhangArea = 0
	let contactArea = 0
	for (let t = 0; t < count; t++) {
		const facing = normals[t * 3] * dx + normals[t * 3 + 1] * dy + normals[t * 3 + 2] * dz
		const at = t * 9
		const highest = -Math.min(
			points[at] * dx + points[at + 1] * dy + points[at + 2] * dz,
			points[at + 3] * dx + points[at + 4] * dy + points[at + 5] * dz,
			points[at + 6] * dx + points[at + 7] * dy + points[at + 8] * dz,
		)
		if (highest <= onBed) {
			if (facing > CONTACT_COS) {
				contactArea += areas[t]
			}
		} else if (facing > sinLimit) {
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
	const candidates = [current]
	for (const side of flatSides(triangles, SIDES_TRIED)) {
		if (!candidates.some((other) => other[0] * side[0] + other[1] * side[1] + other[2] * side[2] > SAME_SIDE_COS)) {
			candidates.push(side)
		}
	}
	const sinLimit = Math.sin(thresholdDeg / DEGREES)
	const scores = candidates.map((down) => ({ down, ...score(triangles, down, sinLimit, bedEpsilon) }))

	const least = Math.min(...scores.map((s) => s.overhangArea))
	const equal = scores.filter((s) => s.overhangArea <= least + EQUAL_OVERHANG_SHARE * triangles.totalArea)
	let chosen = equal.reduce((best, s) => (s.contactArea > best.contactArea ? s : best))
	const now = scores[0]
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
