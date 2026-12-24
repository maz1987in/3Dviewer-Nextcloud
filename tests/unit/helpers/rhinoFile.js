/**
 * Rhino files made for a test with rhino3dm itself, and what the 3DM loader's worker sends
 * for one, decoded by the worker's own code. For the node environment.
 */
import fs from 'node:fs'
import path from 'node:path'
import rhino3dm from 'rhino3dm'

let runtime = null

/**
 * @return {Promise<object>} rhino3dm, started once
 */
export function getRhino() {
	runtime ??= rhino3dm()
	return runtime
}

/**
 * @param {object} rhino - rhino3dm
 * @param {number} [at] - Where its corner is, along X
 * @param {number[]} [colour] - A colour for its points, 0..255 each
 * @return {object} A unit cube, as a mesh
 */
export function cube(rhino, at = 0, colour) {
	const mesh = new rhino.Mesh()
	for (const [a, b, c] of [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]) {
		mesh.vertices().add(a + at, b, c)
		if (colour) {
			mesh.vertexColors().add(...colour)
		}
	}
	for (const face of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
		mesh.faces().addQuadFace(...face)
	}
	mesh.normals().computeNormals()
	return mesh
}

/**
 * @param {object} rhino - rhino3dm
 * @param {object} doc - The document
 * @param {string} name - The layer's name
 * @param {number[]} colour - Its colour, 0..255 each
 * @return {number} Its index
 */
export function addLayer(rhino, doc, name, [r, g, b]) {
	const layer = new rhino.Layer()
	layer.name = name
	layer.color = { r, g, b, a: 255 }
	return doc.layers().add(layer)
}

/**
 * @param {object} rhino - rhino3dm
 * @param {object} [values] - What to set on them: `name`, `layerIndex` and so on
 * @return {object} An object's attributes
 */
export function attributes(rhino, values = {}) {
	return Object.assign(new rhino.ObjectAttributes(), values)
}

/**
 * @param {object} rhino - rhino3dm
 * @param {Uint8Array} bytes - A .3dm
 * @return {{data: object, warnings: object[]}} What the worker sends for it
 */
export function decode(rhino, bytes) {
	const source = fs.readFileSync(path.resolve(process.cwd(), 'src/loaders/three/3DMLoader.js'), 'utf8')
	const from = source.indexOf('{', source.indexOf('function Rhino3dmWorker()')) + 1
	const body = source.slice(from, source.lastIndexOf('}', source.lastIndexOf('export {')))
	const warnings = []
	const self = { postMessage: (message) => warnings.push(message.data) }
	// eslint-disable-next-line no-new-func -- the worker's code is a function's text in the loader too
	const decodeObjects = new Function('self', 'onmessage', 'given', `${body}\nrhino = given\nreturn decodeObjects`)(self, null, rhino)
	const { buffer, byteOffset, byteLength } = bytes
	return { data: decodeObjects(rhino, buffer.slice(byteOffset, byteOffset + byteLength), 0), warnings }
}
