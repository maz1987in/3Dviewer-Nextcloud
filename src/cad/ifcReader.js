/**
 * Reads the shapes of an IFC file with web-ifc, as plain data for the page to build the
 * model from. No three.js: a worker runs this, as does the page where none will start.
 */

/**
 * Get web-ifc ready.
 *
 * @return {Promise<function(object): {result: object, transfer: ArrayBuffer[]}>} Reads a job, as
 *   readIfc; for a file it can't read the result is `{ failure }`, what web-ifc said
 */
export async function openIfc() {
	const { createIfcApi } = await import('../loaders/ifcRuntime.js')
	const api = await createIfcApi()
	return (job) => {
		try {
			return readIfc(api, job)
		} catch (error) {
			// Given back rather than thrown, as OCCT's own `success` is: that web-ifc could not
			// start, or that the read was cancelled, is not the file's fault
			return { result: { failure: String(error?.message ?? error) }, transfer: [] }
		}
	}
}

/**
 * Every shape an IFC file draws, and each place one is drawn. A shape the file places many
 * times (a window, a column) is read once, and each colour is listed once.
 *
 * Memory: web-ifc holds C++ state, so `geometry.delete()` is called on every geometry it
 * gives and `CloseModel` on the model; forgetting either leaks.
 *
 * @param {object} api - A web-ifc instance (createIfcApi)
 * @param {object} job - What to read
 * @param {Uint8Array} job.bytes - The file
 * @return {{result: {schema: string, shapes: Map<number, object>, colours: object[], places: {ids: Uint32Array, colours: Uint32Array, matrices: Float64Array}}, transfer: ArrayBuffer[]}}
 *   The file's IFC version; its shapes (readShape) by their line in the file; its colours,
 *   as web-ifc gives them; and for each place its element's line and its shape's, two
 *   numbers to a place, which colour it has, and its column-major matrix, sixteen
 */
export function readIfc(api, { bytes }) {
	const modelID = api.OpenModel(bytes)
	try {
		const shapes = new Map()
		const colours = new Map()
		const ids = []
		const colourOf = []
		const matrices = []

		// web-ifc's StreamAllMeshes yields a FlatMesh per IFC element; each FlatMesh can
		// carry multiple PlacedGeometry entries (body + holes etc.)
		api.StreamAllMeshes(modelID, (flatMesh) => {
			const placed = flatMesh.geometries
			const count = placed.size()
			for (let i = 0; i < count; i++) {
				const { geometryExpressID, color, flatTransformation } = placed.get(i)
				if (!shapes.has(geometryExpressID)) {
					shapes.set(geometryExpressID, readShape(api, modelID, geometryExpressID))
				}
				const { x, y, z, w } = color || { x: 0.8, y: 0.8, z: 0.8, w: 1 }
				const key = `${x},${y},${z},${w}`
				if (!colours.has(key)) {
					colours.set(key, { x, y, z, w, at: colours.size })
				}
				ids.push(flatMesh.expressID, geometryExpressID)
				colourOf.push(colours.get(key).at)
				for (let n = 0; n < 16; n++) {
					matrices.push(flatTransformation[n])
				}
			}
		})

		const places = { ids: Uint32Array.from(ids), colours: Uint32Array.from(colourOf), matrices: Float64Array.from(matrices) }
		return {
			result: {
				schema: api.GetModelSchema ? api.GetModelSchema(modelID) : 'unknown',
				shapes,
				colours: [...colours.values()].map(({ x, y, z, w }) => ({ x, y, z, w })),
				places,
			},
			transfer: [places, ...shapes.values()].flatMap((arrays) => Object.values(arrays)).map((array) => array.buffer),
		}
	} finally {
		// Free the WASM-side model regardless of success/failure.
		try { api.CloseModel(modelID) } catch { /* already closed */ }
	}
}

/**
 * @param {object} api - A web-ifc instance
 * @param {number} modelID - The open model
 * @param {number} geometryExpressID - A shape's line in the file
 * @return {{positions: Float32Array, normals: Float32Array, indices: Uint32Array}} The shape
 */
function readShape(api, modelID, geometryExpressID) {
	const geometry = api.GetGeometry(modelID, geometryExpressID)
	try {
		// Vertex layout from web-ifc: interleaved [px,py,pz,nx,ny,nz].
		// Both are views over WASM memory: copied before the geometry handle goes out of
		// scope, otherwise the backing buffer is freed out from under us.
		const interleaved = api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize())
		const indices = new Uint32Array(api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize()))

		const vertexCount = interleaved.length / 6
		const positions = new Float32Array(vertexCount * 3)
		const normals = new Float32Array(vertexCount * 3)
		for (let v = 0; v < vertexCount; v++) {
			positions[v * 3] = interleaved[v * 6]
			positions[v * 3 + 1] = interleaved[v * 6 + 1]
			positions[v * 3 + 2] = interleaved[v * 6 + 2]
			normals[v * 3] = interleaved[v * 6 + 3]
			normals[v * 3 + 1] = interleaved[v * 6 + 4]
			normals[v * 3 + 2] = interleaved[v * 6 + 5]
		}
		return { positions, normals, indices }
	} finally {
		// Always release the WASM geometry handle.
		try { geometry.delete() } catch { /* already freed */ }
	}
}
