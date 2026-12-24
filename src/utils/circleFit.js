/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The circle that points lie on, and how well they do. The corners a program cuts a round
 * hole into lie on the circle itself, so the circle through them is the hole as designed.
 */

import { Matrix3, Vector3 } from 'three'

/**
 * How far off the circle a point may be, as a part of its radius: more than a file's rounding
 * puts it, and less than a ball does, whose sides seen from the side are nearly on one too.
 */
export const OFF = 0.002

/** The coarsest rounding that still leaves a hole its shape, as a part of its radius */
const COARSE = 0.03

/** The most one side turns from the last: eight sides are round, a hexagon socket is not */
export const MOST_TURN = 46 * Math.PI / 180

/** The least sides, and the least of the way round, that tell a circle from any bend */
const LEAST_SIDES = 4
const LEAST_ARC = Math.PI / 3

/**
 * Two directions across a third, and across each other.
 *
 * @param {Vector3} normal - A direction, of length 1
 * @return {Vector3[]} The two
 */
export function across(normal) {
	const u = new Vector3(1, 0, 0)
	if (Math.abs(normal.x) > 0.8) {
		u.set(0, 1, 0)
	}
	u.cross(normal).normalize()
	return [u, new Vector3().crossVectors(normal, u)]
}

/**
 * The circle nearest to points, by least squares, seen along an axis.
 *
 * @param {Vector3[]} points - The points
 * @param {Vector3} normal - The axis it turns about, of length 1
 * @return {?{centre: Vector3, radius: number}} The circle, its centre level with the middle of
 *   the points; null for points in line
 */
export function fitCircle(points, normal) {
	const middle = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length)
	const [u, v] = across(normal)
	const offset = new Vector3()
	let [uu, uv, vv, ru, rv, all] = [0, 0, 0, 0, 0, 0]
	for (const point of points) {
		offset.subVectors(point, middle)
		const x = offset.dot(u)
		const y = offset.dot(v)
		const square = x * x + y * y
		uu += x * x
		uv += x * y
		vv += y * y
		ru += x * square
		rv += y * square
		all += square
	}
	const det = 2 * (uu * vv - uv * uv)
	if (!(Math.abs(det) > 1e-12 * all * all)) {
		return null
	}
	const a = (ru * vv - rv * uv) / det
	const b = (rv * uu - ru * uv) / det
	return {
		centre: middle.addScaledVector(u, a).addScaledVector(v, b),
		radius: Math.sqrt(a * a + b * b + all / points.length),
	}
}

/**
 * The ball nearest to points, by least squares.
 *
 * @param {Vector3[]} points - The points
 * @return {?{centre: Vector3, radius: number}} The ball; null for points in one plane
 */
export function fitBall(points) {
	const middle = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length)
	const products = [0, 0, 0, 0, 0, 0, 0, 0, 0]
	const centre = new Vector3()
	const offset = new Vector3()
	let all = 0
	for (const point of points) {
		offset.subVectors(point, middle)
		const from = offset.toArray()
		const square = offset.lengthSq()
		from.forEach((a, i) => from.forEach((b, j) => { products[i * 3 + j] += 2 * a * b }))
		centre.addScaledVector(offset, square)
		all += square
	}
	const matrix = new Matrix3().fromArray(products)
	if (!(Math.abs(matrix.determinant()) > 1e-12 * all ** 3)) {
		return null
	}
	centre.applyMatrix3(matrix.invert())
	const radius = Math.sqrt(centre.lengthSq() + all / points.length)
	return { centre: centre.add(middle), radius }
}

/**
 * The step a file rounded its numbers to, where that is coarse enough to put points off their
 * circle: a glTF made small keeps 11 to 14 bits of each, counted over the whole part, and some
 * programs write few decimals. No file says so; but all its numbers are whole steps apart.
 *
 * @param {Vector3[]} points - Points as they are in the file
 * @param {number} radius - The radius of their circle there
 * @return {number} The step; 0 when they are on no such grid
 */
export function grainOf(points, radius) {
	const gaps = ['x', 'y', 'z'].flatMap((axis) => points.map((point) => point[axis])
		.sort((a, b) => a - b)
		.map((value, i, sorted) => value - sorted[i - 1])
		.filter((gap) => gap > 1e-4 * radius)).sort((a, b) => a - b)
		.filter((gap, i, sorted) => !i || gap - sorted[i - 1] > 1e-4 * radius)
	// Fewer different ones may be whole steps by chance
	if (gaps.length < 6) {
		return 0
	}
	// The least gap may be more steps than one
	for (let parts = 1; parts <= 4; parts++) {
		let step = gaps[0] / parts
		const whole = gaps.every((gap) => {
			const steps = Math.round(gap / step)
			if (steps < 1 || Math.abs(gap - steps * step) > 0.15 * step) {
				return false
			}
			// A wider gap says the step more exactly
			step = gap / steps
			return true
		})
		if (whole) {
			return step <= COARSE * radius ? step : 0
		}
	}
	return 0
}

/**
 * Whether points go round a circle, near enough to it and far enough round.
 *
 * @param {Vector3[]} points - The points, in any order
 * @param {{centre: Vector3, radius: number}} circle - The circle
 * @param {Vector3} normal - The axis it turns about
 * @param {number} [grain] - How far off the file's own rounding may put them besides
 * @return {boolean} Whether they do
 */
export function goesRound(points, { centre, radius }, normal, grain = 0) {
	const [u, v] = across(normal)
	const offset = new Vector3()
	const angles = []
	for (const point of points) {
		offset.subVectors(point, centre)
		const x = offset.dot(u)
		const y = offset.dot(v)
		if (Math.abs(Math.hypot(x, y) - radius) > OFF * radius + grain) {
			return false
		}
		angles.push(Math.atan2(y, x))
	}
	angles.sort((a, b) => a - b)
	// From each to the next round, and from the last to the first
	const turns = angles.map((angle, i) => (i ? angle - angles[i - 1] : angle - angles[angles.length - 1] + 2 * Math.PI))
		.filter((turn) => turn > 1e-3)
		.sort((a, b) => b - a)
	const closed = turns[0] <= MOST_TURN
	const sides = turns.length - (closed ? 0 : 1)
	return sides >= LEAST_SIDES && (closed || (turns[1] <= MOST_TURN && 2 * Math.PI - turns[0] >= LEAST_ARC))
}
