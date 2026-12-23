import { BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, SphereGeometry, SRGBColorSpace } from 'three'

/**
 * @param {?string} text - An attribute that holds numbers, with spaces, commas or both between
 * @return {number[]} The numbers; none for an attribute that is not there
 */
export function numbersOf(text) {
	return (text ?? '').split(/[\s,]+/).filter(Boolean).map(Number).filter(n => !Number.isNaN(n))
}

/**
 * The faces of an index list that ends each with -1, as places in the list.
 *
 * @param {number[]} index - The list
 * @return {number[][]} Each face's places
 */
function facesOf(index) {
	const faces = [[]]
	index.forEach((vertex, at) => {
		if (vertex < 0) {
			faces.push([])
		} else {
			faces.at(-1).push(at)
		}
	})
	return faces.filter((face) => face.length > 0)
}

/**
 * Consecutive places, so many to a face.
 *
 * @param {number} length - How many places there are
 * @param {number[]} counts - Places in each face; the last is repeated until they run out
 * @return {number[][]} Each face's places
 */
function runsOf(length, counts) {
	const faces = []
	for (let at = 0, i = 0; at < length; i++) {
		const count = Math.max(1, counts[Math.min(i, counts.length - 1)])
		faces.push(Array.from({ length: Math.min(count, length - at) }, (_, k) => at + k))
		at += count
	}
	return faces
}

/**
 * @param {number[]} face - A strip's places
 * @return {number[][]} Its triangles, every other one turned so that all face the same way
 */
function cutStrip(face) {
	return face.slice(2).map((at, i) => (i % 2 ? [face[i + 1], face[i], at] : [face[i], face[i + 1], at]))
}

/**
 * @param {number[]} face - A face's places
 * @return {number[][]} Its triangles: a fan from its first corner
 */
function cutFan(face) {
	return face.slice(2).map((at, i) => [face[0], face[i + 1], at])
}

/**
 * @param {Element} el - A solid
 * @param {string} name - The attribute with one of its sizes
 * @param {number} otherwise - What it is when the file does not say
 * @return {number} The size
 */
function sizeOf(el, name, otherwise) {
	return numbersOf(el.getAttribute(name))[0] ?? otherwise
}

/**
 * How each node that lists its triangles does so. `index` is the attribute with the vertices
 * it names, for one that has them; `faces` splits the vertices (their places, for one
 * without an index), and `cut` makes triangles of each.
 */
const SETS = {
	IndexedFaceSet: { index: 'coordIndex', faces: facesOf, cut: cutFan },
	// Some programs end each triangle with -1 here too
	IndexedTriangleSet: { index: 'index', faces: (index) => (index.includes(-1) ? facesOf(index) : runsOf(index.length, [3])), cut: cutFan },
	IndexedTriangleStripSet: { index: 'index', faces: facesOf, cut: cutStrip },
	IndexedTriangleFanSet: { index: 'index', faces: facesOf, cut: cutFan },
	IndexedQuadSet: { index: 'index', faces: (index) => runsOf(index.length, [4]), cut: cutFan },
	TriangleSet: { faces: (places) => runsOf(places.length, [3]), cut: cutFan },
	TriangleStripSet: { faces: (places, el) => runsOf(places.length, numbersOf(el.getAttribute('stripCount'))), cut: cutStrip },
	TriangleFanSet: { faces: (places, el) => runsOf(places.length, numbersOf(el.getAttribute('fanCount'))), cut: cutFan },
	QuadSet: { faces: (places) => runsOf(places.length, [4]), cut: cutFan },
}

/** The solids X3D has nodes for, at its default sizes where the file gives none */
const SOLIDS = {
	Box: (el) => {
		const [x = 2, y = 2, z = 2] = numbersOf(el.getAttribute('size'))
		return new BoxGeometry(x, y, z)
	},
	Sphere: (el) => new SphereGeometry(sizeOf(el, 'radius', 1), 32, 16),
	Cylinder: (el) => {
		const radius = sizeOf(el, 'radius', 1)
		return new CylinderGeometry(radius, radius, sizeOf(el, 'height', 2), 32)
	},
	Cone: (el) => new ConeGeometry(sizeOf(el, 'bottomRadius', 1), sizeOf(el, 'height', 2), 32),
}

/** The nodes a Shape's geometry is read from */
export const GEOMETRY_NODES = [...Object.keys(SETS), ...Object.keys(SOLIDS)]

/**
 * What a node gives each corner of its faces, such as a normal: one to each corner or to
 * each face, named by an index of its own or by the corner's vertex, or the face's number.
 *
 * @param {number[]} values - All the values, one after the other
 * @param {number} size - Numbers in one
 * @param {?string} indexText - The node's index for them, if it has one
 * @param {boolean} perVertex - Whether each corner has one, rather than each face
 * @return {?function(number, number, number): number[]} A value from a corner's place, its
 *   vertex and its face's number; null when there are no values
 */
function lookup(values, size, indexText, perVertex) {
	if (values.length < size) {
		return null
	}
	const index = numbersOf(indexText)
	return (at, vertex, face) => {
		const own = perVertex ? at : face
		const which = index.length > 0 ? index[own] : (perVertex ? vertex : face)
		return values.slice(which * size, which * size + size)
	}
}

/**
 * @param {Element} el - One of GEOMETRY_NODES
 * @param {function(Element, string[]): ?Element} find - The first node of these names in one,
 *   a copy (`USE`) given as what it is a copy of
 * @return {?BufferGeometry} Its triangles, each corner with a normal, and with a colour and
 *   a place on a texture where the file has them; null when it has none
 */
export function readGeometry(el, find) {
	if (SOLIDS[el.tagName]) {
		return SOLIDS[el.tagName](el)
	}
	const set = SETS[el.tagName]
	const points = numbersOf(find(el, ['Coordinate', 'CoordinateDouble'])?.getAttribute('point'))
	const vertices = set.index
		? numbersOf(el.getAttribute(set.index) || el.getAttribute('coordIndex'))
		: Array.from({ length: Math.floor(points.length / 3) }, (_, i) => i)

	const perFace = (name) => /^\s*false\s*$/i.test(el.getAttribute(name) ?? '')
	const colour = find(el, ['Color', 'ColorRGBA'])
	const colours = lookup(numbersOf(colour?.getAttribute('color')), colour?.tagName === 'ColorRGBA' ? 4 : 3, el.getAttribute('colorIndex'), !perFace('colorPerVertex'))
	const normals = lookup(numbersOf(find(el, ['Normal'])?.getAttribute('vector')), 3, el.getAttribute('normalIndex'), !perFace('normalPerVertex'))
	const places = lookup(numbersOf(find(el, ['TextureCoordinate'])?.getAttribute('point')), 2, el.getAttribute('texCoordIndex'), true)

	const out = { position: [], color: [], normal: [], uv: [] }
	const color = new Color()
	set.faces(vertices, el).forEach((face, number) => {
		for (const triangle of set.cut(face)) {
			// A corner the file has no point for would leave the whole model without a size
			if (triangle.some((at) => points[vertices[at] * 3 + 2] === undefined)) {
				continue
			}
			for (const at of triangle) {
				const vertex = vertices[at]
				out.position.push(points[vertex * 3], points[vertex * 3 + 1], points[vertex * 3 + 2])
				if (colours) {
					const [r, g, b] = colours(at, vertex, number)
					out.color.push(...color.setRGB(r ?? 1, g ?? 1, b ?? 1, SRGBColorSpace).toArray())
				}
				out.normal.push(...(normals?.(at, vertex, number) ?? []))
				out.uv.push(...(places?.(at, vertex, number) ?? []))
			}
		}
	})
	if (out.position.length === 0) {
		return null
	}

	const geometry = new BufferGeometry()
	const corners = out.position.length / 3
	for (const [name, size] of [['position', 3], ['color', 3], ['normal', 3], ['uv', 2]]) {
		// Normals or places some corners are without are left out
		if (out[name].length === corners * size) {
			geometry.setAttribute(name, new Float32BufferAttribute(out[name], size))
		}
	}
	if (!geometry.attributes.normal) {
		geometry.computeVertexNormals()
	}
	return geometry
}
