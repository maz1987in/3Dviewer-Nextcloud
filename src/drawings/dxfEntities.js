/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file's entities, parsed by dxf-viewer, with what it leaves out put into terms it
 * draws: the rows and columns of a polygon mesh, a block placed in rows and columns, a
 * spline given only by the points it passes through, and formatting in a dimension's text.
 * Solids can't be read at all; whether there are any is told, so that a file holding nothing
 * else can be told from an empty one.
 */

import { CatmullRomCurve3, Vector3 } from 'three'
import log from 'loglevel'
import { MTextFormatParser } from 'dxf-viewer/src/MTextFormatParser.js'
import DxfParser from 'dxf-viewer/src/parser/DxfParser.js'
import Attribute from 'dxf-viewer/src/parser/entities/attribute.js'
import Polyline from 'dxf-viewer/src/parser/entities/polyline.js'
import { declareLayers, settleHeader } from './dxfConventions.js'

// The parser warns of every entity it has no reader for, thousands in a large drawing
log.setLevel('error', false)

/** Solids and surfaces kept in ACIS, a modeller's own format that nothing here can read. */
const ACIS_ENTITIES = ['3DSOLID', 'BODY', 'REGION', 'SURFACE', 'PLANESURFACE', 'EXTRUDEDSURFACE', 'LOFTEDSURFACE', 'REVOLVEDSURFACE', 'SWEPTSURFACE', 'NURBSURFACE']

/** Copies of a block that one insert may place in rows and columns. */
const MAX_COPIES = 10000

/** Points drawn between two that a spline passes through. */
const FIT_STEPS = 8

/**
 * POLYLINE, keeping the vertex counts of a polygon mesh as `meshM` and `meshN`.
 */
class MeshPolyline {

	constructor() {
		this.reader = new Polyline()
	}

	parseEntity(scanner, curr) {
		const size = {}
		const next = scanner.next
		let inHeader = true
		scanner.next = function() {
			const group = next.call(this)
			if (group.code === 0) {
				// Its vertices have a 71 of their own
				inHeader = false
			} else if (inHeader && group.code === 71) {
				size.meshM = group.value
			} else if (inHeader && group.code === 72) {
				size.meshN = group.value
			} else if (inHeader && group.code === 70) {
				size.meshClosedN = (group.value & 32) !== 0
			}
			return group
		}
		try {
			return Object.assign(this.reader.parseEntity(scanner, curr), size)
		} finally {
			delete scanner.next
		}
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
		const next = scanner.next
		scanner.next = function() {
			let group = next.call(this)
			if (group.code === 101) {
				while (group.code !== 0) {
					group = next.call(this)
				}
			}
			return group
		}
		try {
			return this.reader.parseEntity(scanner, curr)
		} finally {
			delete scanner.next
		}
	}

}
PlainAttribute.ForEntityName = 'ATTRIB'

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
function throughFitPoints({ fitPoints, closed, ...common }) {
	const points = fitPoints.map((p) => new Vector3(p.x, p.y, p.z ?? 0))
	const curve = new CatmullRomCurve3(points, Boolean(closed), 'centripetal')
	// Whole steps between the points, so that each of them is on the line drawn
	const spans = closed ? points.length : points.length - 1
	return {
		...common,
		type: 'POLYLINE',
		is3dPolyline: true,
		vertices: curve.getPoints(spans * FIT_STEPS).map(({ x, y, z }) => ({ x, y, z })),
	}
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
	parser.Parse(text)
	return [...parser.GetText()].map((part) => part?.trim()).filter(Boolean).join(' ')
}

/**
 * @param {object[]} entities - Entities of the file or of a block
 * @return {object[]} The same, in terms dxf-viewer draws
 */
function inDrawnTerms(entities) {
	return entities.flatMap((entity) => {
		if (entity.type === 'INSERT') {
			return copiesOf(entity)
		}
		if (entity.type === 'SPLINE' && !entity.controlPoints && entity.fitPoints?.length > 1) {
			return [throughFitPoints(entity)]
		}
		if (entity.type === 'DIMENSION' && typeof entity.text === 'string') {
			return [{ ...entity, text: plainText(entity.text) }]
		}
		return [entity]
	})
}

/**
 * @param {string} text - A DXF file's groups
 * @return {{dxf: object, solids: boolean}} The parsed file, and whether it holds solids
 *   that can't be read
 * @throws {Error} When it is not a DXF, or is damaged
 */
export function parseDxf(text) {
	const parser = new DxfParser()
	parser.registerEntityHandler(MeshPolyline)
	parser.registerEntityHandler(PlainAttribute)
	const dxf = parser.parseSync(text)
	if (!dxf?.entities && !dxf?.blocks) {
		throw new Error('No ENTITIES section')
	}
	settleHeader(dxf)
	dxf.entities = inDrawnTerms(dxf.entities ?? [])
	dxf.blocks ??= {}
	for (const block of Object.values(dxf.blocks)) {
		if (block.entities) {
			block.entities = inDrawnTerms(block.entities)
		}
	}
	declareLayers(dxf)
	const solids = new RegExp(`^[ \\t]*0\\r?\\n(?:${ACIS_ENTITIES.join('|')})\\r?$`, 'm').test(text)
	return { dxf, solids }
}
