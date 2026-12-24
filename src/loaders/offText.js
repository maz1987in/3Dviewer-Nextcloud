import { Color, SRGBColorSpace } from 'three'
import { triangulate } from '../openscad/readOff.js'

/** The viewer's own grey (BaseLoader), for the faces without a colour in a file that has some */
const UNCOLOURED = new Color(0x888888).toArray()

/** A normal's length may be off by its rounding */
const NORMAL_TOLERANCE = 0.05

/** Vertex lines looked at to tell normals from colours */
const LAYOUT_SAMPLES = 100

/**
 * What an OFF header says is on each vertex line after the position. Its letters come in
 * either order: Geomview has CNOFF, MeshLab writes NCOFF.
 *
 * @param {string} keyword - The file's first word
 * @return {?{dimensions: number, colour: boolean, normal: boolean, texture: boolean, colourFirst: boolean}}
 *   null for a word that is no OFF header
 */
function layoutOf(keyword) {
	const [, letters, dimensions] = /^((?:ST|C|N)*)([2-9])?OFF$/i.exec(keyword ?? '') ?? []
	if (letters === undefined) {
		return null
	}
	const prefix = letters.toUpperCase()
	const colour = prefix.indexOf('C')
	const normal = prefix.replace('ST', '  ').indexOf('N')
	return {
		dimensions: dimensions === '4' ? 4 : 3,
		colour: colour !== -1,
		normal: normal !== -1,
		texture: prefix.includes('ST'),
		// MeshLab, which writes the N before the C, writes the colour before the normal
		colourFirst: normal !== -1 && normal < colour,
	}
}

/**
 * @param {string} word - As the file has it
 * @param {string} what - What it is of, for the message
 * @return {number} The number it is
 */
function toNumber(word, what) {
	const value = parseFloat(word)
	if (Number.isNaN(value)) {
		throw new Error(`${what}: expected a number, got ${JSON.stringify(word)}`)
	}
	return value
}

/**
 * The words of each vertex and each face. A line holds one, with whatever follows it that
 * the header does not say; in a file broken into lines otherwise, each has just what the
 * header says.
 *
 * @param {string[]} lines - What follows the counts, without comments and blank lines
 * @param {number} vertexCount - Vertices the file has
 * @param {number} faceCount - Faces the file has
 * @param {object} layout - From layoutOf()
 * @return {{vertices: string[][], faces: string[][]}} Their words
 */
function readRecords(lines, vertexCount, faceCount, layout) {
	if (lines.length >= vertexCount + faceCount) {
		const vertices = lines.slice(0, vertexCount).map((line) => line.split(/\s+/))
		const faces = lines.slice(vertexCount, vertexCount + faceCount).map((line) => line.split(/\s+/))
		if (vertices.every((words) => words.length >= layout.dimensions) && faces.every((words) => words.length > Number(words[0]))) {
			return { vertices, faces }
		}
	}
	const words = lines.flatMap((line) => line.split(/\s+/))
	const width = layout.dimensions + (layout.normal ? 3 : 0) + (layout.colour ? 3 : 0) + (layout.texture ? 2 : 0)
	let at = 0
	const take = (count) => {
		if (at + count > words.length) {
			throw new Error(`OFF parse error: the file ends at word ${words.length}, before its last vertex or face`)
		}
		return words.slice(at, at += count)
	}
	const vertices = Array.from({ length: vertexCount }, () => take(width))
	const faces = Array.from({ length: faceCount }, (_, face) => take(1 + toNumber(words[at], `OFF face #${face}`)))
	return { vertices, faces }
}

/**
 * Whether a vertex's colour comes before its normal: whichever three numbers are a normal's,
 * by their length, over the first vertices, and as the header has it when they don't say.
 *
 * @param {string[][]} vertices - Each vertex's words after its position
 * @param {boolean} headerSays - By the header
 * @return {boolean} True for the colour first
 */
function colourIsFirst(vertices, headerSays) {
	const isNormal = (words) => Math.abs(Math.hypot(...words.map(Number)) - 1) < NORMAL_TOLERANCE
	let first = 0
	for (const words of vertices.slice(0, LAYOUT_SAMPLES)) {
		first += Number(isNormal(words.slice(-3))) - Number(isNormal(words.slice(0, 3)))
	}
	return first === 0 ? headerSays : first > 0
}

/**
 * Colours as a colour attribute holds them. They are written 0 to 255, or 0 to 1, which one
 * colour alone does not always tell (`1 0 0`) and all of them do. An alpha is read past.
 *
 * @param {string[][]} words - Each colour's red, green, blue and perhaps alpha; none, or one
 *   number, a place in a palette the file does not have, for no colour
 * @return {(?number[])[]} Red, green and blue in linear light, or null for no colour
 */
function readColours(words) {
	const colours = words.map((colour) => (colour.length >= 3 ? colour.slice(0, 4).map((word) => toNumber(word, 'OFF colour')) : null))
	const scale = colours.some((colour) => colour?.some((value) => value > 1)) ? 255 : 1
	const color = new Color()
	return colours.map((colour) => colour && color.setRGB(colour[0] / scale, colour[1] / scale, colour[2] / scale, SRGBColorSpace).toArray())
}

/**
 * A face's triangles: a fan from its first corner, or, where that would turn one of them
 * over, as in a concave face, cut within its outline.
 *
 * @param {number[]} corners - Its corners' places in `points`
 * @param {Float64Array} points - Every vertex's x, y and z
 * @return {number[]} The triangles' corners, three to each
 */
function cutFace(corners, points) {
	const fan = []
	const first = [0, 0, 0]
	for (let i = 1; i < corners.length - 1; i++) {
		const [o, a, b] = [corners[0] * 3, corners[i] * 3, corners[i + 1] * 3]
		const [ax, ay, az] = [points[a] - points[o], points[a + 1] - points[o + 1], points[a + 2] - points[o + 2]]
		const [bx, by, bz] = [points[b] - points[o], points[b + 1] - points[o + 1], points[b + 2] - points[o + 2]]
		const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
		if (normal[0] * first[0] + normal[1] * first[1] + normal[2] * first[2] < 0) {
			return triangulate(corners, points)
		}
		if (!first.some(Boolean)) {
			first.splice(0, 3, ...normal)
		}
		fan.push(corners[0], corners[i], corners[i + 1])
	}
	return fan
}

/**
 * A text OFF model as triangles, each corner on its own so that a face can have a colour.
 *
 * @param {string} keyword - The file's first word, its header
 * @param {number[]} counts - Its vertices and faces
 * @param {string[]} lines - What follows, without comments and blank lines
 * @return {{positions: number[], colours: ?number[]}} Each corner's position, and its colour in
 *   linear light when the file has any
 */
export function readOffModel(keyword, [vertexCount, faceCount], lines) {
	const layout = layoutOf(keyword)
	const { vertices, faces } = readRecords(lines, vertexCount, faceCount, layout)

	const points = new Float64Array(vertexCount * 3)
	vertices.forEach((words, vertex) => {
		for (let axis = 0; axis < 3; axis++) {
			points[vertex * 3 + axis] = toNumber(words[axis], `OFF vertex #${vertex}`)
		}
	})

	let vertexColours = null
	if (layout.colour) {
		const rest = vertices.map((words) => words.slice(layout.dimensions, layout.texture ? -2 : undefined))
		if (!layout.normal) {
			vertexColours = readColours(rest)
		} else if (colourIsFirst(rest, layout.colourFirst)) {
			vertexColours = readColours(rest.map((words) => words.slice(0, -3)))
		} else {
			vertexColours = readColours(rest.map((words) => words.slice(3)))
		}
	}
	const faceColours = readColours(faces.map((words) => words.slice(1 + Number(words[0]))))
	const coloured = vertexColours?.some(Boolean) || faceColours.some(Boolean)

	const positions = []
	const colours = coloured ? [] : null
	faces.forEach((words, face) => {
		const corners = words.slice(1, 1 + Number(words[0])).map(Number)
		if (corners.some((corner) => !Number.isInteger(corner) || corner < 0 || corner >= vertexCount)) {
			throw new Error(`OFF face #${face} names a vertex the file does not have`)
		}
		// An edge or a point, which some files have among their faces, has nothing to draw
		for (const corner of cutFace(corners, points)) {
			positions.push(points[corner * 3], points[corner * 3 + 1], points[corner * 3 + 2])
			colours?.push(...(faceColours[face] ?? vertexColours?.[corner] ?? UNCOLOURED))
		}
	})
	return { positions, colours }
}

/**
 * @param {string} keyword - A file's first word
 * @return {boolean} Whether it is an OFF header
 */
export function isOffHeader(keyword) {
	return layoutOf(keyword) !== null
}
