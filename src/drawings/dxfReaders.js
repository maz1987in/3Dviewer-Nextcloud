/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * dxf-viewer's readers of single entities, keeping groups that they pass over. Each is the
 * reader itself, watched as it takes the file's groups one by one.
 */

import Attribute from 'dxf-viewer/src/parser/entities/attribute.js'
import Hatch from 'dxf-viewer/src/parser/entities/hatch.js'
import Polyline from 'dxf-viewer/src/parser/entities/polyline.js'
import Spline from 'dxf-viewer/src/parser/entities/spline.js'

/**
 * Read an entity, seeing every group its reader is given.
 *
 * @param {object} reader - dxf-viewer's reader
 * @param {object} scanner - The file's groups
 * @param {object} curr - The group the entity starts with
 * @param {function({code: number, value: (string|number|boolean)}, number, function(): object): ?object} see - Called
 *   with each group, its place in the file (a reader may go back and take one twice) and what
 *   gives the one after it; the reader is given what it returns, if anything, instead
 * @return {object} The entity
 */
function readSeeing(reader, scanner, curr, see) {
	const next = scanner.next
	scanner.next = function() {
		const group = next.call(this)
		return see(group, this._pointer, () => next.call(this)) ?? group
	}
	try {
		return reader.parseEntity(scanner, curr)
	} finally {
		delete scanner.next
	}
}

/**
 * POLYLINE, keeping the vertex counts of a polygon mesh as `meshM` and `meshN`, and widths:
 * its own, and those its vertices have for the segment after them.
 */
class MeshPolyline {

	constructor() {
		this.reader = new Polyline()
	}

	parseEntity(scanner, curr) {
		const size = {}
		const widths = []
		let holder = size
		let inHeader = true
		const entity = readSeeing(this.reader, scanner, curr, ({ code, value }) => {
			if (code === 0) {
				// Its vertices have a 71 of their own
				inHeader = false
				holder = {}
				if (value === 'VERTEX') {
					widths.push(holder)
				}
			} else if (code === 40) {
				holder.startWidth = value
			} else if (code === 41) {
				holder.endWidth = value
			} else if (inHeader && code === 71) {
				size.meshM = value
			} else if (inHeader && code === 72) {
				size.meshN = value
			} else if (inHeader && code === 70) {
				size.meshClosedN = (value & 32) !== 0
			}
		})
		entity.vertices.forEach((vertex, i) => Object.assign(vertex, widths[i]))
		return Object.assign(entity, size)
	}

}
MeshPolyline.ForEntityName = 'POLYLINE'

/**
 * ATTRIB, read up to the text object that one of several lines holds (group 101): the
 * object's groups have the attribute's codes and other meanings.
 */
class PlainAttribute {

	constructor() {
		this.reader = new Attribute()
	}

	parseEntity(scanner, curr) {
		return readSeeing(this.reader, scanner, curr, (group, at, next) => {
			if (group.code !== 101) {
				return group
			}
			let after = next()
			while (after.code !== 0) {
				after = next()
			}
			return after
		})
	}

}
PlainAttribute.ForEntityName = 'ATTRIB'

/**
 * SPLINE, with the `weights` of its control points when it is rational.
 */
class WeightedSpline {

	constructor() {
		this.reader = new Spline()
	}

	parseEntity(scanner, curr) {
		const weights = new Map()
		const entity = readSeeing(this.reader, scanner, curr, ({ code, value }, at) => {
			if (code === 41) {
				weights.set(at, value)
			}
		})
		return weights.size > 0 ? Object.assign(entity, { weights: [...weights.values()] }) : entity
	}

}
WeightedSpline.ForEntityName = 'SPLINE'

/**
 * HATCH, with the `weights` of the splines along its edge.
 */
class WeightedHatch {

	constructor() {
		this.reader = new Hatch()
	}

	parseEntity(scanner, curr) {
		// A spline edge starts with its kind and its degree (94), which nothing else here has
		const splines = new Map()
		let current = null
		const entity = readSeeing(this.reader, scanner, curr, ({ code, value }, at) => {
			if (code === 94) {
				current = splines.get(at) ?? new Map()
				splines.set(at, current)
			} else if (code === 72 || code === 92 || code === 0) {
				current = null
			} else if (code === 42) {
				current?.set(at, value)
			}
		})
		const edges = (entity.boundaryLoops ?? []).flatMap((loop) => loop.edges ?? []).filter(({ type }) => type === 4)
		const found = [...splines.values()]
		edges.forEach((edge, i) => {
			if (found[i]?.size > 0) {
				edge.weights = [...found[i].values()]
			}
		})
		return entity
	}

}
WeightedHatch.ForEntityName = 'HATCH'

/** What to register in dxf-viewer's parser over its own. */
export const DXF_READERS = [MeshPolyline, PlainAttribute, WeightedSpline, WeightedHatch]
