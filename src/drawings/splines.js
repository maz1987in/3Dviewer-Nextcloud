/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The points a spline of a DXF is drawn through: its B-spline, with weights when it has them
 * (NURBS, as CAD programs write circles and conics), or a curve through its fit points.
 * Drawn span by span, so that a corner, which is where two spans meet, is a point of it.
 */

import { CatmullRomCurve3, Vector3 } from 'three'

/** Points drawn between two that a spline passes through. */
const FIT_STEPS = 8

/** The fewest segments a span is drawn in, and the angle one segment turns, as in an arc. */
const LEAST_STEPS = 4
const STEP_ANGLE = 5 * Math.PI / 180

const point = (p) => new Vector3(p?.x ?? 0, p?.y ?? 0, p?.z ?? 0)

/**
 * A point of a B-spline, by de Boor's algorithm.
 *
 * @param {object} spline - The spline
 * @param {number} spline.degree - Its degree
 * @param {number[]} spline.knots - Its knots
 * @param {Vector3[]} spline.controls - Its control points, multiplied by their weights
 * @param {?number[]} spline.weights - The weights, null when all are 1
 * @param {number} span - The knot span the parameter is in
 * @param {number} u - The parameter
 * @return {Vector3} The point
 */
function splinePoint({ degree, knots, controls, weights }, span, u) {
	const d = Array.from({ length: degree + 1 }, (_, i) => controls[span - degree + i].clone())
	const w = weights?.slice(span - degree, span + 1)
	for (let r = 1; r <= degree; r++) {
		for (let j = degree; j >= r; j--) {
			const low = knots[span - degree + j]
			const width = knots[j + 1 + span - r] - low
			const share = width > 0 ? (u - low) / width : 0
			d[j].lerpVectors(d[j - 1], d[j], share)
			if (w) {
				w[j] = w[j - 1] + (w[j] - w[j - 1]) * share
			}
		}
	}
	return w ? d[degree].divideScalar(w[degree]) : d[degree]
}

/**
 * How many segments a span is drawn in: its curve turns no more than its control points do.
 *
 * @param {Vector3[]} points - The control points of the span
 * @return {number} The number
 */
function stepsOf(points) {
	const ways = points.slice(1).map((p, i) => p.clone().sub(points[i])).filter((way) => way.lengthSq() > 0)
	let turn = 0
	for (let i = 1; i < ways.length; i++) {
		turn += ways[i].angleTo(ways[i - 1])
	}
	return Math.max(LEAST_STEPS, Math.ceil(turn / STEP_ANGLE - 1e-9))
}

/**
 * @param {object} spline - A SPLINE entity, or a spline edge of a HATCH
 * @param {?number} [each] - Segments each span is drawn in, whatever it turns
 * @return {Vector3[]} Points along it; its control or fit points when they are too few for a
 *   curve of its degree
 */
export function alongSpline(spline, each = null) {
	const degree = spline.degreeOfSplineCurve
	const points = (spline.controlPoints ?? []).map(point)
	const count = points.length
	if (!(degree >= 1) || count <= degree) {
		return (spline.fitPoints ?? points).map(point)
	}
	const given = spline.knotValues ?? []
	const knots = given.length < count + degree + 1 ? Array.from({ length: count + degree + 1 }, (_, i) => i) : given
	const own = spline.weights ?? []
	const weights = own.length === count && own.every((weight) => weight > 0) && own.some((weight) => weight !== own[0]) ? own : null
	const curve = { degree, knots, weights, controls: weights ? points.map((p, i) => p.clone().multiplyScalar(weights[i])) : points }

	const drawn = []
	for (let span = degree; span < count; span++) {
		const from = knots[span]
		const to = knots[span + 1]
		if (!(to > from)) {
			continue
		}
		const steps = each ?? (degree === 1 ? 1 : stepsOf(points.slice(span - degree, span + 1)))
		for (let i = drawn.length ? 1 : 0; i <= steps; i++) {
			drawn.push(splinePoint(curve, span, i === steps ? to : from + (to - from) * i / steps))
		}
	}
	return drawn
}

/**
 * @param {object[]} fitPoints - Points a spline passes through, all that some files give of it
 * @param {boolean} closed - Whether it comes back to the first
 * @return {Vector3[]} Points along a curve through them
 */
export function throughFitPoints(fitPoints, closed) {
	const curve = new CatmullRomCurve3(fitPoints.map(point), closed, 'centripetal')
	// Whole steps between the points, so that each of them is on the line drawn
	const spans = closed ? fitPoints.length : fitPoints.length - 1
	return curve.getPoints(spans * FIT_STEPS)
}
