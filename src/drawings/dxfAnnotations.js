/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * AutoCAD's compound entities, which dxf-viewer has no reader for, as the lines, areas, text
 * and blocks they are drawn as: leaders and multileaders, tables, multilines. Each comes with
 * its `groups`, the pairs of code and value it has in the file (dxfReaders.js).
 *
 * An entity that can't be drawn, such as a table whose block the file lacks, gives null.
 */

import COLORS from 'dxf-viewer/src/parser/AutoCadColorIndex.js'
import dimStyleCodes from 'dxf-viewer/src/parser/DimStyleCodes.js'
import { throughFitPoints } from './splines.js'

// The arrowhead of leaders, by its block's handle, which dxf-viewer doesn't read from styles
const LEADER_HEAD = 'DIMLDRBLK_handle'
dimStyleCodes.set(341, LEADER_HEAD)

/** An arrowhead's width, for its length. */
const HEAD_WIDTH = 1 / 3

/** A leader has no arrowhead where its first segment is shorter than this many of them. */
const HEAD_ROOM = 2

/** Arrowhead size where neither the file nor the entity gives one, as dxf-viewer has it. */
const HEAD_SIZE = 2.5

const DEGREES = 180 / Math.PI

/** What a drawn part takes from the entity it is of. */
const COMMON = ['handle', 'layer', 'color', 'colorIndex', 'lineType', 'lineTypeScale', 'lineweight', 'hidden', 'inPaperSpace', 'ownerHandle']

// `drafting` tells it from a model's own lines and faces (dxfSolidModel.js)
const commonOf = (entity) => ({ ...Object.fromEntries(COMMON.filter((key) => key in entity).map((key) => [key, entity[key]])), drafting: true })

/**
 * @param {{code: number, value: (string|number|boolean)}[]} groups - Some groups
 * @param {number} code - A group code
 * @return {(string|number|boolean|undefined)} The value of the first with it; undefined for none
 */
const first = (groups, code) => groups.find((group) => group.code === code)?.value

/**
 * @param {{code: number, value: (string|number|boolean)}[]} groups - Some groups
 * @param {number} code - The code of a point's x
 * @return {{x: number, y: number, z: number}[]} Every point with it
 */
function pointsOf(groups, code) {
	const points = []
	groups.forEach((group, i) => {
		if (group.code === code) {
			const [y, z] = [groups[i + 1], groups[i + 2]]
			points.push({ x: group.value, y: y?.code === code + 10 ? y.value : 0, z: z?.code === code + 20 ? z.value : 0 })
		}
	})
	return points
}

const along = (p, way, distance) => ({ x: p.x + way.x * distance, y: p.y + way.y * distance, z: p.z + way.z * distance })
export const handleOf = (value) => String(value ?? '').trim().toUpperCase()

/**
 * @param {object} dxf - The parsed file
 * @param {string} handle - The handle of a block's record, as styles and leaders name it
 * @return {?object} The block, or null
 */
function blockOf(dxf, handle) {
	const wanted = handleOf(handle)
	return wanted && wanted !== '0' ? Object.values(dxf.blocks ?? {}).find((block) => handleOf(block.ownerHandle) === wanted) ?? null : null
}

/**
 * @param {number} index - A colour by its number: 0 for the block's, 256 for the layer's
 * @return {object} It, as an entity has it
 */
const indexed = (index) => ({ colorIndex: index, color: index > 0 && index < 256 ? COLORS[index] : null })

/**
 * A colour packed in one number, how it is given in the highest byte.
 *
 * @param {?number} value - The number
 * @return {object} It, as an entity has it; nothing for the entity's own
 */
function unpacked(value) {
	const bits = (value ?? 0) >>> 0
	switch (bits >>> 24) {
	case 0xC0:
		return indexed(256)
	case 0xC2:
		return { colorIndex: null, color: bits & 0xFFFFFF }
	case 0xC3:
		return indexed(bits & 0xFF)
	default:
		return {}
	}
}

/**
 * @param {object} common - What the line takes from its entity
 * @param {{x: number, y: number, z: number}[]} vertices - Its points, in the drawing's coordinates
 * @return {object} It
 */
const lineOf = (common, vertices) => ({ ...common, type: 'POLYLINE', is3dPolyline: true, vertices })

/**
 * The arrowhead at the start of a leader.
 *
 * @param {object} common - What it takes from its entity
 * @param {{x: number, y: number, z: number}[]} points - The leader's points, from its tip
 * @param {number} size - How long it is
 * @param {?object} block - The block it is drawn as, null for the usual one
 * @return {object[]} What it is drawn as; nothing where it has no room
 */
function headOf(common, [tip, next], size, block) {
	const length = Math.hypot(next.x - tip.x, next.y - tip.y, next.z - tip.z)
	if (!(size > 0) || !(length >= HEAD_ROOM * size) || /^_none$/i.test(block?.name ?? '')) {
		return []
	}
	const back = { x: (next.x - tip.x) / length, y: (next.y - tip.y) / length, z: (next.z - tip.z) / length }
	if (block?.entities?.length > 0) {
		// Drawn one unit long, pointing along x
		return [{
			...common,
			type: 'INSERT',
			handle: `${common.handle}:head`,
			name: block.name,
			position: tip,
			xScale: size,
			yScale: size,
			zScale: size,
			rotation: Math.atan2(-back.y, -back.x) * DEGREES,
		}]
	}
	const side = { x: -back.y, y: back.x, z: 0 }
	const end = along(tip, back, size)
	return [{ ...common, type: 'SOLID', points: [tip, along(end, side, size * HEAD_WIDTH / 2), along(end, side, -size * HEAD_WIDTH / 2)] }]
}

/**
 * A leader: a line of its own from an arrowhead to a note, which is another entity.
 *
 * @param {object} entity - The LEADER entity
 * @param {object} dxf - The parsed file
 * @return {?object[]} What it is drawn as
 */
function leader(entity, dxf) {
	const points = pointsOf(entity.groups, 10)
	if (points.length < 2) {
		return null
	}
	const overrides = entity.xdata?.ACAD?.DSTYLE?.values ?? []
	const style = Object.values(dxf.tables?.dimstyle?.dimStyles ?? {}).find(({ name }) => name === first(entity.groups, 3))
	const setting = (name) => {
		const at = overrides.findIndex(({ code, value }, i) => i % 2 === 0 && code === 1070 && dimStyleCodes.get(value) === name)
		return at >= 0 ? overrides[at + 1]?.value : style?.[name] ?? dxf.header?.[`$${name}`]
	}
	const color = setting('DIMCLRD')
	const common = { ...commonOf(entity), ...(color > 0 ? indexed(color) : {}) }
	const spline = first(entity.groups, 72) === 1 && points.length > 2
	const size = (setting('DIMASZ') ?? HEAD_SIZE) * (setting('DIMSCALE') || 1)
	return [
		lineOf(common, spline ? throughFitPoints(points, false).map(({ x, y, z }) => ({ x, y, z })) : points),
		...(first(entity.groups, 71) === 0 ? [] : headOf(common, points, size, blockOf(dxf, setting(LEADER_HEAD)))),
	]
}

/**
 * A multileader's groups by the part of it they are in.
 *
 * @param {{code: number, value: (string|number|boolean)}[]} groups - All of them
 * @return {{own: object[], context: object[], leaders: {groups: object[], lines: object[][]}[]}} Its
 *   own, those of its content, and those of each leader and of each line of that
 */
function partsOf(groups) {
	const parts = { own: [], context: [], leaders: [] }
	let into = parts.own
	for (const group of groups) {
		const text = typeof group.value === 'string' ? group.value.trim() : null
		const current = parts.leaders.at(-1)
		if (group.code === 300 && text === 'CONTEXT_DATA{') {
			into = parts.context
		} else if (group.code === 302 && text === 'LEADER{') {
			parts.leaders.push({ groups: [], lines: [] })
			into = parts.leaders.at(-1).groups
		} else if (group.code === 304 && text === 'LEADER_LINE{' && current) {
			current.lines.push([])
			into = current.lines.at(-1)
		} else if (group.code === 305 && text === '}' && current) {
			into = current.groups
		} else if (group.code === 303 && text === '}') {
			into = parts.context
		} else if (group.code === 301 && text === '}') {
			into = parts.own
		} else {
			into.push(group)
		}
	}
	return parts
}

/**
 * The block a multileader ends in, and the values of the attributes in it.
 *
 * @param {object} common - What it takes from its entity
 * @param {object} parts - The multileader's groups (`partsOf`)
 * @param {object} dxf - The parsed file
 * @return {object[]} What they are drawn as
 */
function blockContent(common, parts, dxf) {
	const { own, context } = parts
	const block = blockOf(dxf, first(context, 341))
	const [position] = pointsOf(context, 15)
	if (!block || !position) {
		return []
	}
	const [scale = { x: 1, y: 1, z: 1 }] = pointsOf(context, 16)
	const angle = first(context, 46) ?? 0
	const color = unpacked(first(context, 93))
	const placed = (p) => {
		const x = (p.x - (block.position?.x ?? 0)) * scale.x
		const y = (p.y - (block.position?.y ?? 0)) * scale.y
		return { x: position.x + x * Math.cos(angle) - y * Math.sin(angle), y: position.y + x * Math.sin(angle) + y * Math.cos(angle), z: position.z }
	}
	const values = new Map()
	let definition = null
	for (const { code, value } of own) {
		if (code === 330) {
			definition = handleOf(value)
		} else if (code === 302 && definition) {
			values.set(definition, value)
		}
	}
	return [
		{ ...common, ...color, type: 'INSERT', handle: `${common.handle}:block`, name: block.name, position, xScale: scale.x, yScale: scale.y, zScale: scale.z, rotation: angle * DEGREES },
		...(block.entities ?? []).filter((entity) => entity.type === 'ATTDEF' && !entity.hidden && entity.startPoint && values.has(handleOf(entity.handle))).map((entity) => ({
			...common,
			...(entity.colorIndex > 0 && entity.colorIndex < 256 ? { colorIndex: entity.colorIndex, color: entity.color } : color),
			type: 'TEXT',
			text: values.get(handleOf(entity.handle)),
			startPoint: placed(entity.startPoint),
			endPoint: entity.endPoint && placed(entity.endPoint),
			textHeight: (entity.textHeight ?? 1) * Math.abs(scale.y),
			xScale: entity.scale || 1,
			rotation: (entity.rotation ?? 0) + angle * DEGREES,
			halign: entity.horizontalJustification,
			valign: entity.verticalJustification,
		})),
	]
}

/**
 * A multileader: its lines, their arrowheads, the landing they end in, and its note or block.
 *
 * @param {object} entity - The MULTILEADER entity
 * @param {object} dxf - The parsed file
 * @return {?object[]} What it is drawn as
 */
function multileader(entity, dxf) {
	const common = commonOf(entity)
	const parts = partsOf(entity.groups)
	const { own, context, leaders } = parts
	const drawn = []

	// 0 is for no line, 2 for a curved one
	const kind = first(own, 170) ?? 1
	const lineCommon = { ...common, ...unpacked(first(own, 91)) }
	const size = first(context, 140) ?? first(own, 42) ?? HEAD_SIZE
	const head = blockOf(dxf, first(own, 342))
	for (const { groups, lines } of kind === 0 ? [] : leaders) {
		const [last] = pointsOf(groups, 10)
		const [way] = pointsOf(groups, 11)
		const landing = last && way ? along(last, way, first(groups, 40) ?? 0) : last
		for (const line of lines) {
			const points = [...pointsOf(line, 10), ...(first(own, 291) === false ? [landing] : [last, landing])]
				.filter((p, i, all) => p && !(all[i - 1] && all[i - 1].x === p.x && all[i - 1].y === p.y && all[i - 1].z === p.z))
			if (points.length < 2) {
				continue
			}
			const curved = kind === 2 && points.length > 2
			drawn.push(lineOf(lineCommon, curved ? throughFitPoints(points, false).map(({ x, y, z }) => ({ x, y, z })) : points), ...headOf(lineCommon, points, size, head))
		}
	}

	const text = first(context, 304)
	if (first(context, 290) === true && typeof text === 'string') {
		const [position] = pointsOf(context, 12)
		const [direction = null] = pointsOf(context, 13)
		drawn.push({
			...common,
			...unpacked(first(context, 90)),
			type: 'MTEXT',
			text,
			position,
			direction,
			height: first(context, 41),
			width: first(context, 43),
			lineSpacing: first(context, 45),
			// Left, middle or right, of its top
			attachmentPoint: first(context, 171),
			extrusionDirection: pointsOf(context, 11)[0],
		})
	} else if (first(context, 296) === true) {
		drawn.push(...blockContent(common, parts, dxf))
	}
	return drawn.length > 0 ? drawn : null
}

/**
 * A table, which the file also has as a block of lines and text, for programs that don't lay
 * out tables.
 *
 * @param {object} entity - The ACAD_TABLE entity
 * @param {object} dxf - The parsed file
 * @return {?object[]} The block, where the table is
 */
function table(entity, dxf) {
	// Its cells have groups with the same codes
	const cells = entity.groups.findIndex(({ code, value }) => code === 100 && value.trim() === 'AcDbTable')
	const reference = cells < 0 ? entity.groups : entity.groups.slice(0, cells)
	const name = first(reference, 2)
	const [position] = pointsOf(reference, 10)
	if (!position || !dxf.blocks?.[name]?.entities) {
		return null
	}
	const [way = { x: 1, y: 0 }] = pointsOf(entity.groups.slice(Math.max(cells, 0)), 11)
	return [{ ...commonOf(entity), type: 'INSERT', name, position, rotation: Math.atan2(way.y, way.x) * DEGREES, extrusionDirection: pointsOf(reference, 210)[0] }]
}

/**
 * A multiline: lines side by side, such as the two faces of a wall. The file gives where each
 * passes every corner, along the corner's mitre, and where between corners it is cut.
 *
 * @param {object} entity - The MLINE entity
 * @return {?object[]} Its lines
 */
function multiline(entity) {
	const { groups } = entity
	const corners = []
	groups.forEach((group, i) => {
		const corner = corners.at(-1)
		if (group.code === 11) {
			corners.push({ at: pointsOf(groups.slice(i, i + 3), 11)[0], elements: [] })
		} else if (group.code === 12 && corner) {
			corner.way = pointsOf(groups.slice(i, i + 3), 12)[0]
		} else if (group.code === 13 && corner) {
			corner.mitre = pointsOf(groups.slice(i, i + 3), 13)[0]
		} else if (group.code === 74 && corner) {
			corner.elements.push([])
		} else if (group.code === 41 && corner) {
			corner.elements.at(-1)?.push(group.value)
		}
	})
	const closed = (first(groups, 71) & 2) !== 0
	const sound = corners.filter(({ way, mitre }) => way && mitre)
	const common = commonOf(entity)
	const lines = []
	for (let element = 0; element < (sound[0]?.elements.length ?? 0); element++) {
		const points = sound.map(({ at, mitre, elements }) => along(at, mitre, elements[element]?.[0] ?? 0))
		let run = []
		const finish = () => {
			if (run.length > 1) {
				lines.push(lineOf(common, run))
			}
			run = []
		}
		for (let i = 0; i < (closed ? points.length : points.length - 1); i++) {
			const end = points[(i + 1) % points.length]
			// Where it starts, and then where it stops and starts again in turn
			const [from = 0, ...cuts] = sound[i].elements[element]?.slice(1) ?? []
			if (from !== 0) {
				finish()
			}
			run.push(...(run.length === 0 ? [along(points[i], sound[i].way, from)] : []))
			cuts.forEach((distance, k) => {
				if (k % 2) {
					finish()
				}
				run.push(along(points[i], sound[i].way, distance))
			})
			if (cuts.length % 2) {
				finish()
			} else {
				run.push(end)
			}
		}
		finish()
	}
	return lines.length > 0 ? lines : null
}

/** The entities drawn here, and what each is drawn as. */
const DRAWN_AS = { LEADER: leader, MULTILEADER: multileader, MLEADER: multileader, ACAD_TABLE: table, MLINE: multiline }

/** Their names, for the reader that keeps their groups. */
export const COMPOUND = Object.keys(DRAWN_AS)

/**
 * @param {object} entity - An entity of one of those kinds, with its `groups`
 * @param {object} dxf - The parsed file
 * @return {?object[]} What it is drawn as, or null when it can't be
 */
export const drawnAs = (entity, dxf) => DRAWN_AS[entity.type](entity, dxf)
