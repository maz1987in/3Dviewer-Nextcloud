/**
 * DXF files written in a test, group by group, and what readDxf makes of them.
 */
import fs from 'node:fs'
import path from 'node:path'
import opentype from 'opentype.js'

const FONT = path.resolve(__dirname, '../../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf')

/** The font the app draws text in, parsed once. */
let parsed = null
export const font = async () => {
	parsed ??= opentype.parse(new Uint8Array(fs.readFileSync(FONT)).buffer)
	return parsed
}

const section = (name, ...groups) => [0, 'SECTION', 2, name, ...groups.flat(), 0, 'ENDSEC']
const table = (name, records) => [0, 'TABLE', 2, name, 70, records.length, ...records.flat(), 0, 'ENDTAB']

/** A LAYER record; a colour below zero switches it off. */
export const layer = (name, color = 7) => [0, 'LAYER', 2, name, 70, 0, 62, color, 6, 'CONTINUOUS']

/** A BLOCK of these entities, its base point at the origin. */
export const block = (name, entities, { record = null, groups = [] } = {}) => [
	0, 'BLOCK', ...(record ? [330, record] : []), 8, '0', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, ...groups, ...entities.flat(), 0, 'ENDBLK', 8, '0',
]

/** A LINE. */
export const line = (from, to, on = '0') => [0, 'LINE', 8, on, 10, from[0], 20, from[1], 30, from[2] ?? 0, 11, to[0], 21, to[1], 31, to[2] ?? 0]

/**
 * A DXF of these parts, each a list of group code and value pairs. Without `layers` it has
 * no LAYER table.
 */
export function dxfFile({ header = [], layers = null, tables = {}, blocks = [], entities = [] }) {
	const groups = [
		...section('HEADER', header),
		...(layers || Object.keys(tables).length
			? section('TABLES', ...(layers ? [table('LAYER', layers)] : []), ...Object.entries(tables).map(([name, records]) => table(name, records)))
			: []),
		...(blocks.length ? section('BLOCKS', ...blocks) : []),
		...section('ENTITIES', ...entities),
		0, 'EOF',
	]
	return new TextEncoder().encode(groups.join('\n') + '\n').buffer
}

/** The low and high end of these primitives along each axis. */
export function extent(primitives) {
	const axes = primitives[0].vertices[0].length
	return Array.from({ length: axes }, (_, axis) => {
		const values = primitives.flatMap(({ vertices }) => vertices.map((v) => v[axis]))
		return [Math.min(...values), Math.max(...values)]
	})
}

/** What these triangles cover, each counted. */
export const areaOf = (triangles) => triangles.reduce((sum, { vertices: [a, b, c] }) => sum
	+ Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2, 0)

export const ofType = (primitives, type) => primitives.filter((p) => p.type === type)
