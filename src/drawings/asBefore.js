/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file as version 3.27.1 of the app read it, which drew less of it and some of it
 * otherwise. Notes, view links and fits are saved from the middle of what was drawn
 * (buildDrawing.js's `origin`), so that middle must stay where it was: what is drawn since
 * may lie outside it. Nothing here is shown.
 *
 * An entity 3.27.1 had no reader for is marked `drafting` (dxfAnnotations.js) or `later`, an
 * attribute it read otherwise has that as `whole` (dxfReaders.js), and a header it took
 * otherwise is the file's `headerBefore` (dxfConventions.js).
 */

import { textChars } from './drawingFonts.js'
import { isRightToLeft } from './rightToLeft.js'
import { alongSpline } from './splines.js'
import { hasWidth } from './widePolyline.js'

/** Segments it drew each span of a spline in space in. */
const SPLINE_STEPS = 8

/** A HATCH edge that is a spline. */
const SPLINE_EDGE = 4

const isLater = ({ drafting, later }) => Boolean(drafting || later)

/**
 * @param {object} entity - An entity that 3.27.1 drew
 * @return {boolean} Whether it drew it in a drawing as anything else than it is drawn now
 */
function wasOther(entity) {
	switch (entity.type) {
	case 'SPLINE':
		return true
	case 'ATTRIB':
		return Boolean(entity.whole) || entity.scale !== 1 || entity.textHeight === undefined
	case 'HATCH':
		return Boolean(entity.boundaryLoops?.some((loop) => loop.edges?.some(({ type }) => type === SPLINE_EDGE)))
	case 'LWPOLYLINE':
	case 'POLYLINE':
		return hasWidth(entity)
	default:
		return false
	}
}

/**
 * @param {object} dxf - The parsed file
 * @param {function(object): object[]} put - What each entity is replaced by
 * @return {object} The same file with those
 */
function withEntities(dxf, put) {
	const of = (holder) => (holder.entities ? { ...holder, entities: holder.entities.flatMap(put) } : holder)
	return { ...of(dxf), blocks: Object.fromEntries(Object.entries(dxf.blocks ?? {}).map(([name, block]) => [name, of(block)])) }
}

const some = (dxf, test) => [dxf, ...Object.values(dxf.blocks ?? {})].some(({ entities }) => entities?.some(test))

/**
 * @param {object} dxf - The parsed file
 * @return {?object} What 3.27.1 laid out as a drawing, with dxf-viewer's own scene; null when
 *   that is what is laid out now
 */
export function drawingBefore(dxf) {
	if (!dxf.headerBefore && !some(dxf, (entity) => isLater(entity) || wasOther(entity)) && !isRightToLeft([...textChars(dxf)].join(''))) {
		return null
	}
	const before = withEntities(dxf, (entity) => {
		if (isLater(entity)) {
			return []
		}
		return [entity.whole ? { ...entity.whole, layer: entity.layer } : entity]
	})
	return { ...before, header: dxf.headerBefore ?? dxf.header }
}

/**
 * @param {object} dxf - The parsed file
 * @return {object} What 3.27.1 read as a model in space (dxfSolidModel.js), its splines
 *   without their weights; the file itself when that is no other
 */
export function modelBefore(dxf) {
	if (!some(dxf, (entity) => isLater(entity) || entity.type === 'SPLINE')) {
		return dxf
	}
	return withEntities(dxf, (entity) => {
		if (isLater(entity)) {
			return []
		}
		return [entity.type === 'SPLINE' ? { ...entity, type: 'POLYLINE', is3dPolyline: true, vertices: splineBefore(entity) } : entity]
	})
}

/**
 * @param {object} spline - A SPLINE entity
 * @return {object[]} The points 3.27.1 drew it through in space
 */
function splineBefore(spline) {
	const { degreeOfSplineCurve: degree, controlPoints = [], knotValues = [], fitPoints } = spline
	return knotValues.length < controlPoints.length + degree + 1
		? fitPoints ?? controlPoints
		: alongSpline({ ...spline, weights: null }, SPLINE_STEPS)
}
