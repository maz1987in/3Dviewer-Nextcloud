/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The 3D content of a DXF file. dxf-viewer draws a file as seen from above, which is what a
 * drawing is, and loses the height of one that holds a model: faces, polygon and polyface
 * meshes, or wires in space. This reads those with their heights, through the blocks they
 * are placed by, as the same lines and triangles.
 *
 * Text, hatches and dimensions are given with the plane each is in, to be laid out there
 * (draftingInSpace.js). A file that has them and no surfaces is drawn as a drawing (`isModel`).
 */

import { Matrix4, Vector3 } from 'three'
import { OcsBasis } from 'dxf-viewer/src/math/Ocs.js'
import { inItsPlane } from './draftingInSpace.js'
import { NOTHING } from './dxfConventions.js'
import { alongSpline } from './splines.js'
import { hasWidth } from './widePolyline.js'

/** Entities that only a drawing holds. */
const DRAFTING = new Set(['TEXT', 'MTEXT', 'DIMENSION', 'HATCH', 'ATTRIB', 'ATTDEF'])

/** Heights within this share of the content's extent are taken as rounding, not as depth. */
const FLAT_SHARE = 1e-3

/** Segments of a full circle, and the fewest of any arc. */
const CIRCLE_SEGMENTS = 64
const ARC_SEGMENTS = 4

/** Blocks within blocks that are followed. */
const MAX_DEPTH = 16

/** Lines and triangles read at most, so that nested blocks can't multiply without end. */
const MAX_PRIMITIVES = 5_000_000

const WHITE = 0xffffff

const point = (p, z = 0) => new Vector3(p?.x ?? 0, p?.y ?? 0, p?.z ?? z)

/**
 * The frame an entity's coordinates are in (its OCS).
 *
 * @param {?object} direction - Its extrusion direction
 * @return {?Matrix4} From its coordinates to the drawing's, or null when they are the same
 */
function frameOf(direction) {
	const basis = OcsBasis(direction)
	return basis ? new Matrix4().makeBasis(basis.ax, basis.ay, basis.az) : null
}

/**
 * Points along an arc, about the origin in the XY plane.
 *
 * @param {number} from - Start angle, radians
 * @param {number} sweep - Angle turned, radians
 * @param {(cos: number, sin: number) => Vector3} at - A point of it
 * @return {Vector3[]} Them, both ends included
 */
function alongArc(from, sweep, at) {
	const steps = Math.max(ARC_SEGMENTS, Math.ceil(Math.abs(sweep) / (2 * Math.PI) * CIRCLE_SEGMENTS))
	return Array.from({ length: steps + 1 }, (_, i) => {
		const angle = from + sweep * i / steps
		return at(Math.cos(angle), Math.sin(angle))
	})
}

/**
 * @param {?number} start - Start angle, radians
 * @param {?number} end - End angle
 * @return {number} The angle between them counter-clockwise, a full turn when they are equal
 */
function sweepOf(start, end) {
	const turn = 2 * Math.PI
	const sweep = (((end ?? turn) - (start ?? 0)) % turn + turn) % turn
	return sweep < 1e-9 ? turn : sweep
}

/**
 * The points of a polyline in a plane, its bulges turned to arcs.
 *
 * @param {object[]} vertices - Its vertices, each with the bulge of the segment after it
 * @param {boolean} closed - Whether the last joins the first
 * @param {number} z - Its height
 * @return {Vector3[]} The points
 */
function bulged(vertices, closed, z) {
	const points = []
	for (let i = 0; i < vertices.length; i++) {
		const a = vertices[i]
		const b = vertices[(i + 1) % vertices.length]
		points.push(new Vector3(a.x, a.y, z))
		const bulge = i + 1 < vertices.length || closed ? a.bulge : 0
		const chord = Math.hypot(b.x - a.x, b.y - a.y)
		if (!bulge || chord === 0) {
			continue
		}
		// The bulge is the tangent of a quarter of the arc's angle
		const sweep = 4 * Math.atan(bulge)
		const offset = (1 - bulge * bulge) / (4 * bulge)
		const cx = (a.x + b.x) / 2 - (b.y - a.y) * offset
		const cy = (a.y + b.y) / 2 + (b.x - a.x) * offset
		const radius = Math.hypot(a.x - cx, a.y - cy)
		const arc = alongArc(Math.atan2(a.y - cy, a.x - cx), sweep, (cos, sin) => new Vector3(cx + cos * radius, cy + sin * radius, z))
		points.push(...arc.slice(1, -1))
	}
	if (closed && points.length > 1) {
		points.push(points[0].clone())
	}
	return points
}

/**
 * @param {object} entity - A polyline in a plane
 * @param {{lines: Vector3[][], frame: ?Matrix4}} shape - Its line
 * @return {object} That, and the area it covers when it has a width
 */
function withArea(entity, shape) {
	return hasWidth(entity) ? { ...shape, laid: inItsPlane(entity, shape.frame) } : shape
}

/**
 * What one entity draws, in its own coordinates.
 *
 * @param {object} entity - The entity
 * @return {{lines?: Vector3[][], faces?: Vector3[][], points?: Vector3[], frame?: ?Matrix4, laid?: ?object}} Runs
 *   of points, faces of three or four corners, single points, and the frame all are in; or
 *   what is to be laid out in a plane, and that plane
 */
function shapeOf(entity) {
	switch (entity.type) {
	case 'LINE':
		return { lines: [entity.vertices.map((p) => point(p))] }
	case 'CIRCLE':
	case 'ARC': {
		const { center, radius } = entity
		const full = entity.type === 'CIRCLE'
		const arc = alongArc(full ? 0 : entity.startAngle ?? 0, full ? 2 * Math.PI : sweepOf(entity.startAngle, entity.endAngle),
			(cos, sin) => new Vector3(center.x + cos * radius, center.y + sin * radius, center.z ?? 0))
		return { lines: [arc], frame: frameOf(entity.extrusionDirection) }
	}
	case 'ELLIPSE': {
		// In the drawing's own coordinates, in the plane its extrusion direction gives
		const major = point(entity.majorAxisEndPoint)
		const normal = OcsBasis(entity.extrusionDirection)?.az ?? new Vector3(0, 0, 1)
		const minor = new Vector3().crossVectors(normal, major).multiplyScalar(entity.axisRatio ?? 1)
		const centre = point(entity.center)
		return { lines: [alongArc(entity.startAngle ?? 0, sweepOf(entity.startAngle, entity.endAngle), (cos, sin) => centre.clone().addScaledVector(major, cos).addScaledVector(minor, sin))] }
	}
	case 'SPLINE':
		return { lines: [alongSpline(entity)] }
	case 'LWPOLYLINE':
		return withArea(entity, { lines: [bulged(entity.vertices ?? [], entity.shape, entity.elevation ?? 0)], frame: frameOf(entity.extrusionDirection) })
	case 'POLYLINE':
		return polyline(entity)
	case '3DFACE':
		return { faces: [entity.vertices.filter(Boolean).map((p) => point(p))] }
	case 'SOLID':
	case 'TRACE': {
		// Its corners cross over: the third and fourth are the other way round
		const [a, b, c, d] = entity.points
		return { faces: [[a, b, d ?? c, c].map((p) => point(p))], frame: frameOf(entity.extrusionDirection) }
	}
	case 'POINT':
		return { points: [point(entity.position)] }
	case 'TEXT':
	case 'MTEXT':
	case 'ATTRIB':
	case 'HATCH':
	case 'DIMENSION':
		return { laid: inItsPlane(entity, frameOf(entity.extrusionDirection)) }
	default:
		return {}
	}
}

/**
 * The four kinds of POLYLINE.
 *
 * @param {object} entity - The entity
 * @return {{lines?: Vector3[][], faces?: Vector3[][], frame?: ?Matrix4}} What it draws
 */
function polyline(entity) {
	const vertices = entity.vertices ?? []
	if (entity.isPolyfaceMesh) {
		const corners = vertices.filter((v) => v.threeDPolylineMesh).map((v) => point(v))
		const faces = vertices
			.filter((v) => v.faces && !v.threeDPolylineMesh)
			// Corners are counted from 1. A negative one only hides the edge after it, and some
			// programs write it as the 16 bits it is stored in
			.map((v) => v.faces.filter(Boolean).map((index) => corners[Math.abs(index > 0x7fff ? index - 0x10000 : index) - 1]).filter(Boolean))
		return { faces }
	}
	if (entity.is3dPolygonMesh) {
		return { faces: polygonMesh(entity, vertices.filter((v) => !v.splineControlPoint).map((v) => point(v))) }
	}
	const drawn = vertices.filter((v) => !v.splineControlPoint)
	if (entity.is3dPolyline) {
		const points = drawn.map((v) => point(v))
		return { lines: [entity.shape && points.length > 1 ? [...points, points[0]] : points] }
	}
	return withArea(entity, { lines: [bulged(drawn, entity.shape, entity.elevation ?? drawn[0]?.z ?? 0)], frame: frameOf(entity.extrusionDirection) })
}

/**
 * @param {object} entity - A polygon mesh
 * @param {Vector3[]} grid - Its vertices, row by row
 * @return {Vector3[][]} Its faces
 */
function polygonMesh(entity, grid) {
	const { meshM: rows, meshN: columns } = entity
	if (!(rows > 1 && columns > 1) || rows * columns > grid.length) {
		return []
	}
	const faces = []
	for (let i = 0; i < (entity.shape ? rows : rows - 1); i++) {
		for (let j = 0; j < (entity.meshClosedN ? columns : columns - 1); j++) {
			const at = (row, column) => grid[(row % rows) * columns + (column % columns)]
			faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)])
		}
	}
	return faces
}

/**
 * Where an INSERT puts its block. One in rows and columns is already an insert per copy
 * (dxfEntities.js).
 *
 * @param {object} insert - The INSERT entity
 * @param {?object} origin - The block's base point
 * @return {Matrix4} From the block's coordinates to those the insert is in
 */
function placementOf(insert, origin) {
	const at = point(insert.position)
	const base = point(origin)
	return (frameOf(insert.extrusionDirection) ?? new Matrix4())
		.multiply(new Matrix4().makeTranslation(at.x, at.y, at.z))
		.multiply(new Matrix4().makeRotationZ((insert.rotation ?? 0) * Math.PI / 180))
		.multiply(new Matrix4().makeScale(insert.xScale || 1, insert.yScale || 1, insert.zScale || 1))
		.multiply(new Matrix4().makeTranslation(-base.x, -base.y, -base.z))
}

/**
 * A dimension's block, as an insert of it. It is in the dimension's own frame, at the height
 * of its text unless it has heights itself.
 *
 * @param {object} dimension - The DIMENSION entity
 * @param {object} block - Its block
 * @return {object} The insert
 */
function insertOf(dimension, block) {
	const raised = (block.entities ?? []).some(({ position, startPoint, center, vertices = [], points = [] }) => [position, startPoint, center, ...vertices, ...points].some((p) => p?.z))
	return {
		...dimension,
		type: 'INSERT',
		name: block.name,
		position: { x: 0, y: 0, z: raised ? 0 : dimension.middleOfText?.z ?? 0 },
		rotation: 0,
		drafting: true,
	}
}

/**
 * @param {object} entity - An entity
 * @param {?object} layer - The layer it is on
 * @param {?{color: number}} from - The insert of the block it is in
 * @return {number} Its colour: its own, its block's (index 0) or its layer's (256, or none)
 */
function colorOf(entity, layer, from) {
	if (entity.colorIndex === 0) {
		return from?.color ?? WHITE
	}
	return (entity.colorIndex === 256 ? null : entity.color) ?? layer?.color ?? WHITE
}

/**
 * The points, lines and triangles of a DXF file, with their heights, and its text, hatches
 * and dimensions.
 *
 * @param {object} dxf - The parsed file
 * @yields {{type: 'POINT'|'POLYLINE'|'TRIANGLE', layer: string, color: number, vertices: number[][], drafting: (boolean|undefined)}}
 *   As dxf-viewer's SceneReader yields a drawing's, with three coordinates each; `drafting`
 *   for those that are of a dimension or a leader. And of type `DRAFTING`, what is still to
 *   be laid out: an `entity`, and the `plane` it is in
 */
export function* readModel(dxf) {
	const layers = dxf.tables?.layer?.layers ?? {}
	const pointsShown = dxf.header?.$PDMODE !== NOTHING
	const blocks = new Map(Object.values(dxf.blocks ?? {}).map((block) => [block.name, block]))
	const inserts = new Map([dxf, ...blocks.values()].flatMap(({ entities }) => entities ?? []).filter(({ type }) => type === 'INSERT').map((insert) => [insert.handle, insert]))
	const layerOf = (entity, from) => {
		const own = entity.layer ?? '0'
		return own === '0' && from ? from.layer : own
	}
	let drawn = 0

	/**
	 * @param {object[]} entities - Entities of the file or of a block
	 * @param {?Matrix4} matrix - Where the block is
	 * @param {?{layer: string, color: number, drafting: ?boolean}} within - What the insert gives the block's own
	 * @param {number} depth - How many blocks it is inside
	 */
	function* walk(entities, matrix, within, depth) {
		for (const listed of entities ?? []) {
			const drawnAs = listed.type === 'DIMENSION' && blocks.get(listed.block)
			const entity = drawnAs ? insertOf(listed, drawnAs) : listed
			let from = within
			// A block's attribute is beside the insert that it is of
			const insert = entity.type === 'ATTRIB' && inserts.get(entity.ownerHandle)
			if (insert) {
				const on = layerOf(insert, within)
				from = { ...within, layer: on, color: colorOf(insert, layers[on], within) }
			}
			// What is on layer 0 of a block takes the layer of the insert
			const layer = layerOf(entity, from)
			if (entity.hidden || entity.inPaperSpace || layers[layer]?.frozen) {
				continue
			}
			const drafting = entity.drafting || from?.drafting
			const color = colorOf(entity, layers[layer], from)
			if (entity.type === 'INSERT') {
				const block = blocks.get(entity.name)
				if (!block || depth >= MAX_DEPTH) {
					continue
				}
				const placement = placementOf(entity, block.position)
				yield* walk(block.entities, matrix ? matrix.clone().multiply(placement) : placement, { layer, color, drafting }, depth + 1)
				continue
			}
			let shape
			try {
				shape = shapeOf(entity)
			} catch {
				// An entity without the groups it needs is left out, as in a drawing
				continue
			}
			const place = (p) => {
				const v = p.clone()
				if (shape.frame) {
					v.applyMatrix4(shape.frame)
				}
				if (matrix) {
					v.applyMatrix4(matrix)
				}
				return v.toArray()
			}
			if (shape.laid) {
				const { entity: flat, plane } = shape.laid
				yield { type: 'DRAFTING', layer, color, entity: flat, plane: matrix ? matrix.clone().multiply(plane) : plane }
				drawn++
			}
			const usable = (vertices) => vertices.every((v) => v.every(Number.isFinite))
			for (const line of shape.lines ?? []) {
				const vertices = line.map(place)
				if (vertices.length > 1 && usable(vertices)) {
					yield { type: 'POLYLINE', layer, color, vertices, drafting }
					drawn++
				}
			}
			for (const vertices of (pointsShown ? shape.points ?? [] : []).map((p) => [place(p)]).filter(usable)) {
				yield { type: 'POINT', layer, color, vertices }
				drawn++
			}
			for (const face of shape.faces ?? []) {
				const corners = face.map(place)
				for (let i = 2; i < corners.length; i++) {
					const vertices = [corners[0], corners[i - 1], corners[i]]
					// A triangle is written as a face whose last two corners are one
					if (usable(vertices) && String(vertices[1]) !== String(vertices[2]) && String(vertices[0]) !== String(vertices[2])) {
						yield { type: 'TRIANGLE', layer, color, vertices, drafting }
						drawn++
					}
				}
			}
			if (drawn > MAX_PRIMITIVES) {
				return
			}
		}
	}
	yield* walk(dxf.entities, null, null, 0)
}

/**
 * @param {object[]} primitives - What a file holds (`readModel`)
 * @return {object[]} The lines and triangles of the model itself: a dimension or a leader is
 *   no part of it, and points alone are a survey's
 */
export const shapeIn = (primitives) => primitives.filter(({ type, drafting }) => !drafting && (type === 'TRIANGLE' || type === 'POLYLINE'))

/**
 * Whether a file holds a model in space rather than a drawing: surfaces that aren't flat,
 * or only lines and these not flat. Drafts often carry a stray height (a line snapped to
 * something above, spot heights of a survey), and drawn as a model would lose their text.
 *
 * @param {object} dxf - The parsed file
 * @param {object[]} primitives - What it holds (`readModel`)
 * @return {boolean} True for a model
 */
export function isModel(dxf, primitives) {
	const spread = (list) => {
		const low = [Infinity, Infinity, Infinity]
		const high = [-Infinity, -Infinity, -Infinity]
		for (const { vertices } of list) {
			for (const vertex of vertices) {
				for (let axis = 0; axis < 3; axis++) {
					low[axis] = Math.min(low[axis], vertex[axis])
					high[axis] = Math.max(high[axis], vertex[axis])
				}
			}
		}
		return high[2] - low[2] > FLAT_SHARE * Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2])
	}
	const solid = shapeIn(primitives)
	if (spread(solid.filter(({ type }) => type === 'TRIANGLE'))) {
		return true
	}
	const entities = [...dxf.entities, ...Object.values(dxf.blocks ?? {}).flatMap((block) => block.entities ?? [])]
	return !entities.some(({ type }) => DRAFTING.has(type)) && spread(solid)
}
