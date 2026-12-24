/**
 * Reads one CAD file with OCCT, and makes of its result what the page builds the model
 * from. Plain data in and out, and no three.js: the CAD worker runs this, as does the page
 * where no worker will start.
 */
import { faceOfVertices } from '../loaders/brepFaces.js'
import { paintResult, trianglesByColour } from '../loaders/occtColours.js'
import { readProducts } from '../loaders/stepProducts.js'
import { logger } from '../utils/logger.js'

const READERS = { step: 'ReadStepFile', iges: 'ReadIgesFile', brep: 'ReadBrepFile' }

/**
 * @param {object} occt - The OCCT runtime (getOcct)
 * @param {object} job - What to read
 * @param {'step'|'iges'|'brep'} job.format - Its format
 * @param {Uint8Array} job.bytes - The file
 * @param {?object} [job.look] - The colours it is drawn in, for a shape that holds none (shapeLooks)
 * @param {boolean} [job.products] - Read a STEP file's products too
 * @return {{result: object, transfer: ArrayBuffer[]}} flatResult's; `result.products` is
 *   readProducts', or null when they were not asked for or can't be read
 */
export function readOcct(occt, { format, bytes, look = null, products = false }) {
	const read = occt[READERS[format]](bytes, null)
	if (look && read?.success && Array.isArray(read.meshes)) {
		paintResult(read, look)
	}
	const { result, transfer } = flatResult(read)
	return { result: { ...result, products: products && result.success ? productsOf(bytes) : null }, transfer }
}

/**
 * @param {Uint8Array} bytes - A STEP file
 * @return {?Map<string, object>} Its products by name
 */
function productsOf(bytes) {
	try {
		return readProducts(bytes)
	} catch (error) {
		// The model is shown without its product data, as before it was read
		logger.warn('STEPLoader', 'Could not read the STEP products', { error: error.message })
		return null
	}
}

/**
 * OCCT's result with its lists of numbers as typed arrays: a list is copied from one
 * thread to another number by number, and a typed array's buffer only changes hands.
 *
 * @param {object} read - A result as OCCT returns it (see occt-runtime.js)
 * @return {{result: {success: boolean, root: ?object, meshes: object[]}, transfer: ArrayBuffer[]}}
 *   The result, its meshes as flatMesh makes them, and the buffers it holds
 */
export function flatResult(read) {
	const meshes = Array.isArray(read?.meshes) ? read.meshes.map(flatMesh) : []
	const transfer = meshes
		.flatMap(({ position, normal, index, faceOf }) => [position, normal, index, faceOf])
		.filter(Boolean)
		.map((array) => array.buffer)
	return { result: { success: Boolean(read?.success), root: read?.root ?? null, meshes }, transfer }
}

/**
 * @param {object} mesh - A mesh as OCCT returns it
 * @return {{name: string, position: ?Float32Array, normal: ?Float32Array, index: ?(Uint16Array|Uint32Array), faceOf: ?Uint32Array, runs: {colour: ?number[], count: number}[]}}
 *   Its points, null when it has none; the face each is on (faceOfVertices); and its
 *   triangles' corners in one run a colour, with how many corners each run has
 */
export function flatMesh(mesh) {
	const position = mesh.attributes?.position?.array
	if (!position?.length) {
		return { name: mesh.name, position: null, normal: null, index: null, faceOf: null, runs: [] }
	}
	const normal = mesh.attributes.normal?.array
	const corners = mesh.index?.array
	const runs = trianglesByColour(mesh, corners ?? [])
	let index = null
	if (corners) {
		// 65,535 marks a break in a strip, so it is no corner's number in 16 bits
		index = new (position.length / 3 > 65535 ? Uint32Array : Uint16Array)(runs.reduce((sum, run) => sum + run.index.length, 0))
		let at = 0
		for (const run of runs) {
			index.set(run.index, at)
			at += run.index.length
		}
	}
	return {
		name: mesh.name,
		position: Float32Array.from(position),
		normal: normal?.length === position.length ? Float32Array.from(normal) : null,
		index,
		faceOf: faceOfVertices(mesh, position.length / 3),
		runs: runs.map(({ colour, index: { length } }) => ({ colour, count: length })),
	}
}
