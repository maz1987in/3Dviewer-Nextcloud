/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * dxf-viewer's readers of single entities, keeping groups that they pass over. Each is the
 * reader itself, watched as it takes the file's groups one by one. And readers for entities
 * that it has none for.
 */

import Attribute from 'dxf-viewer/src/parser/entities/attribute.js'
import Dimension from 'dxf-viewer/src/parser/entities/dimension.js'
import Hatch from 'dxf-viewer/src/parser/entities/hatch.js'
import Polyline from 'dxf-viewer/src/parser/entities/polyline.js'
import Solid from 'dxf-viewer/src/parser/entities/solid.js'
import Spline from 'dxf-viewer/src/parser/entities/spline.js'
import { checkCommonEntityProperties } from 'dxf-viewer/src/parser/ParseHelpers.js'
import { COMPOUND } from './dxfAnnotations.js'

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
	const following = () => next.call(scanner)
	scanner.next = () => {
		const group = next.call(scanner)
		return see(group, scanner._pointer, following) ?? group
	}
	try {
		return reader.parseEntity(scanner, curr)
	} finally {
		// Not deleted, which makes a scanner slow to read from for the rest of the file
		scanner.next = next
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
		const start = scanner._pointer
		let embeds = false
		const entity = readSeeing(this.reader, scanner, curr, (group, at, next) => {
			if (group.code !== 101) {
				return group
			}
			embeds = true
			let after = next()
			while (after.code !== 0) {
				after = next()
			}
			return after
		})
		if (embeds && !scanner.isEOF()) {
			// As it was read with the object's groups, for where the drawing was then (asBefore.js)
			scanner._pointer = start
			entity.whole = this.reader.parseEntity(scanner, curr)
		}
		return entity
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

/**
 * TRACE, which is a SOLID by another name. `later`, as for the dimensions below: see asBefore.js.
 */
class Trace {

	constructor() {
		this.reader = new Solid()
	}

	parseEntity(scanner, curr) {
		return { ...this.reader.parseEntity(scanner, curr), type: 'SOLID', later: true }
	}

}
Trace.ForEntityName = 'TRACE'

/**
 * A kind of dimension that dxf-viewer doesn't know, drawn as the file's block of it.
 *
 * @param {string} name - The entity's name
 * @param {number} kind - Its number among the kinds of dimensions, which its own groups say otherwise
 * @return {Function} Its reader
 */
function blockDimension(name, kind) {
	return class {

		static ForEntityName = name

		constructor() {
			this.reader = new Dimension()
		}

		parseEntity(scanner, curr) {
			return { ...this.reader.parseEntity(scanner, curr), type: 'DIMENSION', dimensionType: kind, later: true }
		}

	}
}

/**
 * An entity by what all entities have (its layer, its colour) and, if asked to, its `groups`:
 * those of its own, in the order they are in the file.
 */
class PlainEntity {

	/**
	 * @param {boolean} keep - Whether to keep its groups
	 */
	constructor(keep) {
		this.keep = keep
	}

	parseEntity(scanner, curr) {
		const entity = { type: curr.value }
		const groups = []
		// The marks of the classes it is made of: the first is of what all entities have
		let marks = 0
		for (curr = scanner.next(); curr.code !== 0; curr = scanner.next()) {
			marks += curr.code === 100 ? 1 : 0
			const common = marks < 2 || curr.code >= 1000
			if (!(common && checkCommonEntityProperties(entity, curr, scanner)) && this.keep) {
				groups.push(curr)
			}
		}
		return this.keep ? { ...entity, groups } : entity
	}

}

/**
 * VIEWPORT, by the handle of what it is cut to, as `outline`: that is an entity of the sheet
 * and shows no more than the viewport's edge (sheets.js). None for a plain rectangle.
 */
class Viewport {

	constructor() {
		this.reader = new PlainEntity(true)
	}

	parseEntity(scanner, curr) {
		const { type, groups } = this.reader.parseEntity(scanner, curr)
		return { type, outline: groups.find(({ code }) => code === 340)?.value ?? null }
	}

}
Viewport.ForEntityName = 'VIEWPORT'

/**
 * WIPEOUT, a mask, by its `corners`. It is an image's frame with nothing in it: a place, the
 * two sides of a pixel, how many of those it has, and the outline it is cut to, in pixels
 * from the middle of the first one, downwards.
 */
class Wipeout {

	constructor() {
		this.reader = new PlainEntity(true)
	}

	parseEntity(scanner, curr) {
		const { groups, ...entity } = this.reader.parseEntity(scanner, curr)
		const first = (code) => groups.find((group) => group.code === code)?.value ?? 0
		const all = (code) => groups.filter((group) => group.code === code).map(({ value }) => value)
		const [width, height] = [first(13) || 1, first(23) || 1]
		const ys = all(24)
		const clip = all(14).map((x, i) => [x, ys[i] ?? 0])
		let outline = [[-0.5, -0.5], [width - 0.5, height - 0.5]]
		if (first(280) !== 0 && clip.length > 1) {
			outline = clip
		}
		if (outline.length === 2) {
			const [[x1, y1], [x2, y2]] = outline
			outline = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
		}
		return {
			...entity,
			corners: outline.map(([x, y]) => {
				const [right, up] = [x + 0.5, height - y - 0.5]
				return { x: first(10) + first(11) * right + first(12) * up, y: first(20) + first(21) * right + first(22) * up }
			}),
			// See asBefore.js
			later: true,
		}
	}

}
Wipeout.ForEntityName = 'WIPEOUT'

/** How solid a fill is that takes it from its layer, or from the INSERT it is placed by; the rest is above 0. */
export const BY_LAYER = 0
export const BY_BLOCK = -1

/**
 * How much of what is under it a transparency lets be seen. CAD programs stop at 90%.
 *
 * @param {number} value - A transparency as a DXF has it: whose it is in its highest byte (2
 *   is its own; else the layer's or the block's), and how solid in its lowest
 * @return {number} How solid that is, from 0.1 to 1, or BY_LAYER or BY_BLOCK
 */
export function opacityOf(value) {
	switch (value >>> 24) {
	case 2:
		return Math.max(0.1, (value & 0xFF) / 255)
	case 1:
		return BY_BLOCK
	default:
		return BY_LAYER
	}
}

/** The entities whose transparency is kept: those that can be fills, and what places a block of them. */
const SEEN_THROUGH = new Set(['INSERT', 'HATCH', 'SOLID', 'TRACE', 'LWPOLYLINE', 'POLYLINE'])

/**
 * @param {object} reader - The reader of one of those
 * @return {object} One that keeps its transparency too, as `opacity`
 */
function withOpacity(reader) {
	return {
		parseEntity(scanner, curr) {
			let opacity
			let isOwn = true
			const entity = readSeeing(reader, scanner, curr, ({ code, value }) => {
				// A polyline's vertices come after it, each with groups of its own
				isOwn &&= code !== 0
				if (isOwn && code === 440) {
					opacity ??= opacityOf(value)
				}
			})
			if (entity && opacity !== undefined) {
				entity.opacity = opacity
			}
			return entity
		},
	}
}

/** What is between entities, or no entity that is seen, and so not missed. */
const NOT_SEEN = new Set(['SEQEND', 'VERTEX', 'ENDBLK', 'ENDSEC', 'EOF', 'LIGHT', 'SUN', 'CAMERA',
	'SECTIONOBJECT', 'LAYOUTPRINTCONFIG', 'POSITIONMARKER', 'GEOPOSITIONMARKER'])

/**
 * Give dxf-viewer's parser these readers over its own, and one for every entity it has none
 * for: it passes those over without a word.
 *
 * @param {object} parser - A DxfParser
 */
export function registerReaders(parser) {
	const readers = [MeshPolyline, PlainAttribute, WeightedSpline, WeightedHatch, Trace, Viewport, Wipeout, blockDimension('ARC_DIMENSION', 8), blockDimension('LARGE_RADIAL_DIMENSION', 9)]
	readers.forEach((reader) => parser.registerEntityHandler(reader))
	for (const name of SEEN_THROUGH) {
		if (parser._entityHandlers[name]) {
			parser._entityHandlers[name] = withOpacity(parser._entityHandlers[name])
		}
	}
	const [kept, plain] = [new PlainEntity(true), new PlainEntity(false)]
	parser._entityHandlers = new Proxy(parser._entityHandlers, {
		get: (known, name) => known[name] ?? (COMPOUND.includes(name) ? kept : NOT_SEEN.has(name) ? undefined : plain),
	})
}
