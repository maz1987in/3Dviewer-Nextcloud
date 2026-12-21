/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Where one model fits another best, by turning and moving it, never by resizing it: Compare's
 * Align. Both are given as points in millimetres (compare/samplePoints.js).
 *
 * The fit starts from 170 places: the model as it is, the same with its centroid moved onto
 * the other's, and the 24 turns that lay its principal axes on the other's, each with the
 * centroids meeting or moved a quarter of the other's extent either way along each axis.
 * Each is tried by ICP (iterative closest point) on a few hundred of its points, the best
 * few go on with a few thousand, and the one with the most points close to the other model,
 * then the smallest median gap, is refined with all of them. Each ICP round pairs every point
 * with the nearest point of the other model (compare/pointTree.js), leaves out pairs much
 * further apart than the median once it has settled, and finds the turn and move that bring
 * the pairs closest (Horn's method). When too few points come close, the other model is
 * fitted to this one and the fit turned round: the open model may be the part. Plain
 * JavaScript: it runs in the print-check worker.
 */

import { buildPointTree } from './pointTree.js'

// Every start is tried on this many points for a few rounds; the best few go on with more
const SCREEN_SAMPLE = 500
const SCREEN_ROUNDS = 8
const SHORTLIST = 8
const START_SAMPLE = 2000
const START_ROUNDS = 20
// And the best of those with all the points
const FINAL_ROUNDS = 60
// Besides centroid on centroid, each turn also starts with the centroid moved this share of
// the target's extent along each of its axes, either way: a part of a model has its own centroid
const OFFSET_SHARE = 0.25
// The best stops early when its median gap changes by less than this share of itself
const SETTLED = 1e-4
// From this round on, pairs further than TRIM times the median gap are left out
const TRIM_FROM_ROUND = 3
const TRIM = 2.5
// A fit is refused when fewer than this share of the points are within NEAR of the size
const MIN_INLIERS = 0.5
const NEAR = 0.02

/**
 * The eigenvalues and eigenvectors of a symmetric matrix (cyclic Jacobi).
 *
 * @param {number[][]} matrix - n × n, symmetric
 * @return {{values: number[], vectors: number[][]}} Values from the largest down; the k-th
 *   vector is column k of `vectors`
 */
export function symmetricEigen(matrix) {
	const n = matrix.length
	const a = matrix.map((row) => row.slice())
	const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
	for (let sweep = 0; sweep < 64; sweep++) {
		let off = 0
		for (let p = 0; p < n; p++) {
			for (let q = p + 1; q < n; q++) {
				off += a[p][q] * a[p][q]
			}
		}
		if (off < 1e-30) {
			break
		}
		for (let p = 0; p < n; p++) {
			for (let q = p + 1; q < n; q++) {
				if (Math.abs(a[p][q]) < 1e-300) {
					continue
				}
				const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
				const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
				const c = 1 / Math.sqrt(t * t + 1)
				const s = t * c
				for (let k = 0; k < n; k++) {
					const akp = a[k][p]
					const akq = a[k][q]
					a[k][p] = c * akp - s * akq
					a[k][q] = s * akp + c * akq
				}
				for (let k = 0; k < n; k++) {
					const apk = a[p][k]
					const aqk = a[q][k]
					a[p][k] = c * apk - s * aqk
					a[q][k] = s * apk + c * aqk
				}
				for (let k = 0; k < n; k++) {
					const vkp = v[k][p]
					const vkq = v[k][q]
					v[k][p] = c * vkp - s * vkq
					v[k][q] = s * vkp + c * vkq
				}
			}
		}
	}
	const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i])
	return {
		values: order.map((i) => a[i][i]),
		vectors: v.map((row) => order.map((i) => row[i])),
	}
}

const determinant = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])

/**
 * @param {Float32Array} points - xyz per point
 * @return {number[]} Their centroid
 */
function centroidOf(points) {
	const c = [0, 0, 0]
	const count = points.length / 3
	for (let i = 0; i < points.length; i += 3) {
		c[0] += points[i]
		c[1] += points[i + 1]
		c[2] += points[i + 2]
	}
	return c.map((value) => value / Math.max(count, 1))
}

/**
 * The principal axes of points about their centroid.
 *
 * @param {Float32Array} points - xyz per point
 * @param {number[]} c - Their centroid
 * @return {number[][]} 3 × 3, the axes as columns, the longest first, turned so their
 *   determinant is 1
 */
function axesOf(points, c) {
	const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
	for (let i = 0; i < points.length; i += 3) {
		const d = [points[i] - c[0], points[i + 1] - c[1], points[i + 2] - c[2]]
		for (let r = 0; r < 3; r++) {
			for (let k = 0; k < 3; k++) {
				m[r][k] += d[r] * d[k]
			}
		}
	}
	const { vectors } = symmetricEigen(m)
	if (determinant(vectors) < 0) {
		for (let r = 0; r < 3; r++) {
			vectors[r][2] = -vectors[r][2]
		}
	}
	return vectors
}

const multiply = (a, b) => a.map((row) => [0, 1, 2].map((k) => row[0] * b[0][k] + row[1] * b[1][k] + row[2] * b[2][k]))

const transpose = (m) => [0, 1, 2].map((r) => [0, 1, 2].map((k) => m[k][r]))

const apply = (r, p) => [0, 1, 2].map((k) => r[k][0] * p[0] + r[k][1] * p[1] + r[k][2] * p[2])

/**
 * The 24 turns of a cube: every signed permutation matrix whose determinant is 1.
 *
 * @return {number[][][]} 3 × 3 each
 */
function cubeTurns() {
	const turns = []
	const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
	for (const permutation of permutations) {
		for (let signs = 0; signs < 8; signs++) {
			const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
			for (let r = 0; r < 3; r++) {
				m[r][permutation[r]] = (signs >> r) & 1 ? -1 : 1
			}
			if (determinant(m) > 0) {
				turns.push(m)
			}
		}
	}
	return turns
}

/**
 * The turn that brings centred points `p` closest to centred points `q` (Horn's method).
 *
 * @param {number[][]} s - Σ p qᵀ, 3 × 3
 * @return {number[][]} The turn, 3 × 3
 */
function bestTurn(s) {
	const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = s
	const { vectors } = symmetricEigen([
		[xx + yy + zz, yz - zy, zx - xz, xy - yx],
		[yz - zy, xx - yy - zz, xy + yx, zx + xz],
		[zx - xz, xy + yx, -xx + yy - zz, yz + zy],
		[xy - yx, zx + xz, yz + zy, -xx - yy + zz],
	])
	const [w, x, y, z] = vectors.map((row) => row[0])
	return [
		[w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y)],
		[2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x)],
		[2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
	]
}

/**
 * Every n-th point, at most `count` of them.
 *
 * @param {Float32Array} points - xyz per point
 * @param {number} count - How many at most
 * @return {Float32Array} Them
 */
function strided(points, count) {
	const total = points.length / 3
	if (total <= count) {
		return points
	}
	const step = total / count
	const out = new Float32Array(count * 3)
	for (let i = 0; i < count; i++) {
		const from = Math.floor(i * step) * 3
		out[i * 3] = points[from]
		out[i * 3 + 1] = points[from + 1]
		out[i * 3 + 2] = points[from + 2]
	}
	return out
}

/**
 * Find where `source` fits `target` best.
 *
 * The compared model is fitted to the open one. When too few of its points come near, the
 * open model may be the part (a scan of half a part, the compared model its whole CAD
 * export): the open model is then fitted to the compared one, and the fit turned round.
 *
 * @param {Float32Array} source - xyz per point of the model to move, in millimetres
 * @param {Float32Array} target - xyz per point of the model it is fitted to, in millimetres
 * @param {object} [options] - Options
 * @param {number} [options.diagonal] - The target's size, for refusing a poor fit; its points'
 *   box when not given
 * @param {?Float32Array} [options.sourceNormals] - A unit normal per source point, where the
 *   model has a surface, for measuring a gap to it
 * @param {?Float32Array} [options.targetNormals] - The same for the target
 * @param {function(number, number): void} [options.onProgress] - `(done, total)`, in points
 *   paired
 * @return {{matrix: number[], median: number, inliers: number, refused: boolean}} The turn
 *   and move from source to target (4 × 4, column-major); the median gap of the fit, to the
 *   other model's surface where it has normals and to its nearest point where not; the share
 *   of the points within 2 % of the size; and whether that is too few
 */
export function alignPoints(source, target, { diagonal = null, sourceNormals = null, targetNormals = null, onProgress = null } = {}) {
	const size = diagonal ?? diagonalOf(target)
	// Both ways are counted from the start; a fit that needs only one jumps to the end
	const total = workOf(source.length / 3) + workOf(target.length / 3)
	let done = 0
	const step = Math.max(1, Math.floor(total / 100))
	let reported = 0
	const advance = (by) => {
		done += by
		if (onProgress && done - reported >= step) {
			reported = done
			onProgress(Math.min(done, total), total)
		}
	}

	let fit = fitOneWay(source, target, targetNormals, size, advance)
	if (!(fit.inliers >= MIN_INLIERS) && source.length > 0 && target.length > 0) {
		const backward = fitOneWay(target, source, sourceNormals, size, advance)
		if (backward.inliers > fit.inliers) {
			const r = transpose(backward.r)
			const t = apply(r, backward.t).map((value) => -value)
			fit = { ...backward, r, t }
		}
	}
	if (onProgress && reported < total) {
		onProgress(total, total)
	}

	const { r, t } = fit
	return {
		matrix: [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, t[0], t[1], t[2], 1],
		median: fit.median,
		inliers: fit.inliers,
		refused: !(fit.inliers >= MIN_INLIERS),
	}
}

// Every start: the model as it is, centroid on centroid, and 24 turns at 7 places each
const STARTS = 2 + 24 * 7

/**
 * @param {number} count - Points of the model moved
 * @return {number} Points paired in fitting it one way
 */
function workOf(count) {
	return STARTS * (SCREEN_ROUNDS + 1) * Math.min(count, SCREEN_SAMPLE)
		+ SHORTLIST * (START_ROUNDS + 1) * Math.min(count, START_SAMPLE)
		+ (FINAL_ROUNDS + 1) * count
}

/**
 * Fit `source` to `target` one way: every start screened, the best few refined, the best of
 * those refined with every point.
 *
 * @param {Float32Array} source - xyz per point of the model to move
 * @param {Float32Array} target - xyz per point of the model it is fitted to
 * @param {?Float32Array} targetNormals - A unit normal per target point, or null
 * @param {number} size - The open model's diagonal
 * @param {function(number): void} advance - Counts points paired
 * @return {{r: number[][], t: number[], median: number, inliers: number}} The fit
 */
function fitOneWay(source, target, targetNormals, size, advance) {
	const targetPoints = target.slice()
	const normals = targetNormals?.length === target.length ? targetNormals.slice() : null
	const tree = buildPointTree(targetPoints, { inPlace: true, alongside: normals ? [normals] : [] })
	const screen = strided(source, SCREEN_SAMPLE)
	const sample = strided(source, START_SAMPLE)

	const sourceCentre = centroidOf(source)
	const targetCentre = centroidOf(target)
	const sourceAxes = axesOf(source, sourceCentre)
	const targetAxes = axesOf(target, targetCentre)
	const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
	const starts = [
		{ r: identity, t: [0, 0, 0] },
		{ r: identity, t: targetCentre.map((value, k) => value - sourceCentre[k]) },
	]
	const extents = extentsAlong(target, targetCentre, targetAxes)
	const offsets = [[0, 0, 0]]
	for (let axis = 0; axis < 3; axis++) {
		for (const sign of [-1, 1]) {
			offsets.push([0, 1, 2].map((k) => sign * OFFSET_SHARE * extents[axis] * targetAxes[k][axis]))
		}
	}
	for (const turn of cubeTurns()) {
		const r = multiply(multiply(targetAxes, turn), transpose(sourceAxes))
		const moved = apply(r, sourceCentre)
		for (const offset of offsets) {
			starts.push({ r, t: targetCentre.map((value, k) => value - moved[k] + offset[k]) })
		}
	}

	/**
	 * Refine a start by ICP.
	 *
	 * @param {Float32Array} points - The source points used
	 * @param {{r: number[][], t: number[]}} start - Where it starts
	 * @param {number} rounds - At most this many
	 * @param {boolean} settle - Stop early once the median settles
	 * @return {{r: number[][], t: number[], median: number, inliers: number, rounds: number}} The fit
	 */
	const refine = (points, start, rounds, settle) => {
		const count = points.length / 3
		const moved = new Float32Array(points.length)
		const pairs = new Float32Array(points.length)
		const gaps = new Float32Array(count)
		const sorted = new Float32Array(count)
		let r = start.r
		let t = start.t
		let median = Infinity
		let inliers
		let round = 0
		for (; ; round++) {
			// Pair every point, where it is now, with its nearest target point
			let near = 0
			const [[r00, r01, r02], [r10, r11, r12], [r20, r21, r22]] = r
			for (let i = 0; i < count; i++) {
				const x = points[i * 3]
				const y = points[i * 3 + 1]
				const z = points[i * 3 + 2]
				moved[i * 3] = r00 * x + r01 * y + r02 * z + t[0]
				moved[i * 3 + 1] = r10 * x + r11 * y + r12 * z + t[1]
				moved[i * 3 + 2] = r20 * x + r21 * y + r22 * z + t[2]
				gaps[i] = Math.sqrt(tree.nearestSq(moved[i * 3], moved[i * 3 + 1], moved[i * 3 + 2]))
				const j = tree.lastFound()
				pairs[i * 3] = targetPoints[j * 3]
				pairs[i * 3 + 1] = targetPoints[j * 3 + 1]
				pairs[i * 3 + 2] = targetPoints[j * 3 + 2]
				if (gaps[i] <= NEAR * size) {
					near++
				}
			}
			advance(count)
			sorted.set(gaps)
			sorted.sort()
			const previous = median
			median = sorted[Math.floor((count - 1) / 2)]
			inliers = near / Math.max(count, 1)
			if (round === rounds || (settle && Math.abs(previous - median) <= SETTLED * median)) {
				break
			}

			// The turn and move that bring the kept pairs closest
			const limit = round >= TRIM_FROM_ROUND && median > 0 ? TRIM * median : Infinity
			const cp = [0, 0, 0]
			const cq = [0, 0, 0]
			let kept = 0
			for (let i = 0; i < count; i++) {
				if (gaps[i] <= limit) {
					for (let k = 0; k < 3; k++) {
						cp[k] += moved[i * 3 + k]
						cq[k] += pairs[i * 3 + k]
					}
					kept++
				}
			}
			if (kept < 3) {
				break
			}
			for (let k = 0; k < 3; k++) {
				cp[k] /= kept
				cq[k] /= kept
			}
			const s = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
			for (let i = 0; i < count; i++) {
				if (gaps[i] <= limit) {
					for (let a = 0; a < 3; a++) {
						const pa = moved[i * 3 + a] - cp[a]
						for (let b = 0; b < 3; b++) {
							s[a][b] += pa * (pairs[i * 3 + b] - cq[b])
						}
					}
				}
			}
			const turn = bestTurn(s)
			const turned = apply(turn, cp)
			const move = cq.map((value, k) => value - turned[k])
			r = multiply(turn, r)
			const tt = apply(turn, t)
			t = tt.map((value, k) => value + move[k])
		}
		// Rounds not needed still count, so progress reaches its total
		advance((rounds - round) * count)
		return { r, t, median, inliers: Math.round(inliers * 1000) / 1000 }
	}

	// Most points close to the target first, then the smallest median gap: a part slid along
	// a flat face keeps a small median with many points off the model
	const better = (a, b) => (a.inliers !== b.inliers ? b.inliers - a.inliers : a.median - b.median)
	const screened = starts.map((start) => refine(screen, start, SCREEN_ROUNDS, false)).sort(better)
	const shortlist = screened.slice(0, SHORTLIST).map((start) => refine(sample, start, START_ROUNDS, false)).sort(better)
	/**
	 * The median gap of a fit to the target's surface: a point near the target is measured
	 * along the normal of its nearest target point, so the gap is not the spacing of the
	 * target's points; one further than 2 % of the size stays as far as that point, so a
	 * part slid past an edge is not measured to the plane beyond it.
	 *
	 * @param {Float32Array} points - The source points
	 * @param {{r: number[][], t: number[]}} fit - The fit
	 * @param {number} limit - The size the 2 % is of
	 * @return {number} The median
	 */
	const surfaceMedian = (points, fit, limit) => {
		const count = points.length / 3
		const gaps = new Float32Array(count)
		const [[r00, r01, r02], [r10, r11, r12], [r20, r21, r22]] = fit.r
		for (let i = 0; i < count; i++) {
			const x = points[i * 3]
			const y = points[i * 3 + 1]
			const z = points[i * 3 + 2]
			const mx = r00 * x + r01 * y + r02 * z + fit.t[0]
			const my = r10 * x + r11 * y + r12 * z + fit.t[1]
			const mz = r20 * x + r21 * y + r22 * z + fit.t[2]
			const gap = Math.sqrt(tree.nearestSq(mx, my, mz))
			const j = tree.lastFound()
			gaps[i] = gap > NEAR * limit || j < 0
				? gap
				: Math.abs((mx - targetPoints[j * 3]) * normals[j * 3] + (my - targetPoints[j * 3 + 1]) * normals[j * 3 + 1] + (mz - targetPoints[j * 3 + 2]) * normals[j * 3 + 2])
		}
		gaps.sort()
		return count > 0 ? gaps[Math.floor((count - 1) / 2)] : Infinity
	}

	const final = refine(source, shortlist[0], FINAL_ROUNDS, true)
	return { ...final, median: normals ? surfaceMedian(source, final, size) : final.median }
}

/**
 * How far points reach along each axis, about their centroid.
 *
 * @param {Float32Array} points - xyz per point
 * @param {number[]} c - Their centroid
 * @param {number[][]} axes - Axes as columns
 * @return {number[]} The extent along each, from its lowest point to its highest
 */
function extentsAlong(points, c, axes) {
	const low = [Infinity, Infinity, Infinity]
	const high = [-Infinity, -Infinity, -Infinity]
	for (let i = 0; i < points.length; i += 3) {
		const d = [points[i] - c[0], points[i + 1] - c[1], points[i + 2] - c[2]]
		for (let axis = 0; axis < 3; axis++) {
			const along = d[0] * axes[0][axis] + d[1] * axes[1][axis] + d[2] * axes[2][axis]
			low[axis] = Math.min(low[axis], along)
			high[axis] = Math.max(high[axis], along)
		}
	}
	return high.map((value, axis) => (Number.isFinite(value) ? value - low[axis] : 0))
}

/**
 * @param {Float32Array} points - xyz per point
 * @return {number} The diagonal of their box
 */
function diagonalOf(points) {
	const min = [Infinity, Infinity, Infinity]
	const max = [-Infinity, -Infinity, -Infinity]
	for (let i = 0; i < points.length; i += 3) {
		for (let k = 0; k < 3; k++) {
			min[k] = Math.min(min[k], points[i + k])
			max[k] = Math.max(max[k], points[i + k])
		}
	}
	return points.length ? Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) : 0
}
