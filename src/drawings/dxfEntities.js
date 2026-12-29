/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file's entities, parsed by dxf-viewer, with what it leaves out put into terms it
 * draws: the rows and columns of a polygon mesh, a block placed in rows and columns, a
 * spline given only by the points it passes through, formatting in a dimension's text, and
 * leaders, tables and multilines (dxfAnnotations.js). What can't be put so is set apart.
 * Solids can't be read at all; whether there are any is told, so that a file holding nothing
 * else can be told from an empty one.
 */

import log from 'loglevel'
import { MTextFormatParser } from 'dxf-viewer/src/MTextFormatParser.js'
import DxfParser from 'dxf-viewer/src/parser/DxfParser.js'
import { COMPOUND, drawnAs, handleOf } from './dxfAnnotations.js'
import { declareLayers, settleHeader } from './dxfConventions.js'
import { opacityOf, registerReaders } from './dxfReaders.js'
import { sortHandles } from './drawOrder.js'
import { throughFitPoints } from './splines.js'
import { ACIS_ENTITIES } from './undrawn.js'

// The parser warns of every entity it has no reader for, thousands in a large drawing
log.setLevel('error', false)

/** The entities dxf-viewer draws, or that are left out on purpose (ATTDEF, an attribute's pattern). */
const DRAWN = new Set(['LINE', 'POLYLINE', 'LWPOLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'POINT', 'SPLINE', 'INSERT', 'TEXT', 'MTEXT',
	'3DFACE', 'SOLID', 'DIMENSION', 'ATTRIB', 'ATTDEF', 'HATCH', 'WIPEOUT'])

/** The kinds of DIMENSION that dxf-viewer draws from their points: linear and aligned. */
const LINEAR = 1

/** Copies of a block that one insert may place in rows and columns. */
const MAX_COPIES = 10000

/**
 * An INSERT of rows and columns, as one insert for each copy.
 *
 * @param {object} insert - The INSERT entity
 * @return {object[]} The copies, or the insert itself when there is one
 */
function copiesOf(insert) {
	const columns = Math.max(1, insert.columnCount || 1)
	const rows = Math.max(1, insert.rowCount || 1)
	if (columns * rows === 1 || columns * rows > MAX_COPIES || !insert.position) {
		return [insert]
	}
	const angle = (insert.rotation ?? 0) * Math.PI / 180
	const copies = []
	for (let i = 0; i < rows * columns; i++) {
		const x = (i % columns) * (insert.columnSpacing || 0)
		const y = Math.floor(i / columns) * (insert.rowSpacing || 0)
		copies.push({
			...insert,
			// The scene keeps inserts by handle, for the attributes attached to them
			handle: i === 0 ? insert.handle : `${insert.handle}:${i}`,
			columnCount: 1,
			rowCount: 1,
			position: {
				...insert.position,
				x: insert.position.x + x * Math.cos(angle) - y * Math.sin(angle),
				y: insert.position.y + x * Math.sin(angle) + y * Math.cos(angle),
			},
		})
	}
	return copies
}

/**
 * @param {object} spline - A SPLINE entity without control points
 * @return {object} A polyline through the points it was drawn by
 */
function asPolyline({ fitPoints, closed, ...common }) {
	return {
		...common,
		type: 'POLYLINE',
		is3dPolyline: true,
		vertices: throughFitPoints(fitPoints, Boolean(closed)).map(({ x, y, z }) => ({ x, y, z })),
	}
}

/**
 * A text's column breaks (\N), which dxf-viewer would draw as letters. Its columns are drawn
 * as one, so each is a new line, but for those at the end, which nothing comes after.
 *
 * @param {string} text - A text with MTEXT's formatting codes
 * @return {string} The text without column breaks
 */
function inOneColumn(text) {
	if (!text.includes('\\N')) {
		return text
	}
	// Each code by its first two characters, so that the second backslash of \\ starts none
	const parts = text.match(/\\[\s\S]|[^\\]+|\\$/g)
	let last = parts.length
	while (last > 0 && (parts[last - 1] === '\\N' || /^[\s}]+$/.test(parts[last - 1]))) {
		last--
	}
	return parts.map((part, i) => (part !== '\\N' ? part : i < last ? '\\P' : '')).join('')
}

/**
 * @param {string} text - A dimension's own text, with MTEXT's formatting codes
 * @return {string} The text alone; a tolerance stacked as \S+0.1^-0.1; becomes "+0.1 -0.1"
 */
function plainText(text) {
	if (!text.includes('\\')) {
		return text
	}
	const parser = new MTextFormatParser()
	parser.Parse(inOneColumn(text))
	return [...parser.GetText()].map((part) => part?.trim()).filter(Boolean).join(' ')
}

/**
 * Put the entities of the file or of a block in terms dxf-viewer draws, and set apart those
 * that can't be, as its `undrawn`.
 *
 * @param {object} holder - The parsed file, or a block of it
 * @param {object} dxf - The parsed file
 */
function putInDrawnTerms(holder, dxf) {
	const undrawn = []
	holder.entities = holder.entities.flatMap((entity) => {
		if (entity.type === 'VIEWPORT') {
			// Not seen itself, and so not missed
			if (entity.outline) {
				dxf.viewportOutlines.add(handleOf(entity.outline))
			}
			return []
		}
		if (COMPOUND.includes(entity.type)) {
			const drawn = drawnAs(entity, dxf)
			if (drawn) {
				return drawn
			}
		}
		if (!DRAWN.has(entity.type)) {
			undrawn.push(entity)
			return []
		}
		if (entity.type === 'INSERT') {
			return copiesOf(entity)
		}
		if (entity.type === 'SPLINE' && !entity.controlPoints && entity.fitPoints?.length > 1) {
			return [asPolyline(entity)]
		}
		if (entity.type === 'DIMENSION') {
			if (((entity.dimensionType ?? 0) & 0xf) > LINEAR && !dxf.blocks[entity.block]) {
				undrawn.push(entity)
				return []
			}
			return [typeof entity.text === 'string' ? { ...entity, text: plainText(entity.text) } : entity]
		}
		return [entity]
	}).map((entity) => (entity.type === 'MTEXT' && typeof entity.text === 'string' ? { ...entity, text: inOneColumn(entity.text) } : entity))
	holder.undrawn = undrawn
}

/** Characters looked back for the start of a layer's record: most often, and with all the extended data it may have. */
const NEAR = 4096
const FAR = 131072

/**
 * @param {string} text - A DXF file's groups
 * @return {Map<string, number>} How solid each layer is that isn't wholly, by its name: that is
 *   in its extended data, which the parser drops
 */
function layerOpacities(text) {
	const found = new Map()
	const groups = /1001[ \t]*\r?\nAcCmTransparency[ \t]*\r?\n[ \t]*1071[ \t]*\r?\n[ \t]*(-?\d+)/g
	for (let match = groups.exec(text); match; match = groups.exec(text)) {
		// The record it is in: the last to start before it, which has to be a layer's. After a 0
		// that is no group code comes one, never a name
		const recordIn = (length) => text.slice(Math.max(0, match.index - length), match.index).split(/\n[ \t]*0[ \t]*\r?\n(?=[A-Z])/)
		let parts = recordIn(NEAR)
		if (parts.length === 1) {
			parts = recordIn(FAR)
		}
		const record = parts.pop()
		const name = /^LAYER[ \t]*\r?\n(?:[^\n]*\n[^\n]*\n)*?[ \t]*2[ \t]*\r?\n([^\r\n]*)/.exec(record)?.[1]
		const opacity = opacityOf(Number(match[1]))
		if (name !== undefined && opacity > 0 && opacity < 1) {
			found.set(name, opacity)
		}
	}
	return found
}

/**
 * @param {string} text - A DXF file's groups
 * @return {{dxf: object, solids: boolean}} The parsed file, and whether it holds solids
 *   that can't be read
 * @throws {Error} When it is not a DXF, or is damaged
 */
export function parseDxf(text) {
	const parser = new DxfParser()
	registerReaders(parser)
	const dxf = parser.parseSync(text)
	if (!dxf?.entities && !dxf?.blocks) {
		throw new Error('No ENTITIES section')
	}
	settleHeader(dxf)
	dxf.entities ??= []
	dxf.blocks ??= {}
	dxf.viewportOutlines = new Set()
	dxf.sortHandles = sortHandles(text)
	dxf.layerOpacities = layerOpacities(text)
	for (const holder of [dxf, ...Object.values(dxf.blocks)]) {
		if (holder.entities) {
			putInDrawnTerms(holder, dxf)
		}
	}
	declareLayers(dxf)
	const solids = new RegExp(`^[ \\t]*0\\r?\\n(?:${ACIS_ENTITIES.join('|')})\\r?$`, 'm').test(text)
	return { dxf, solids }
}
