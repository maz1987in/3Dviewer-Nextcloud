import * as THREE from 'three'
import { BaseLoader } from '../BaseLoader.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'
import { createIfcApi } from '../ifcRuntime.js'

/**
 * IFC (Industry Foundation Classes) loader.
 *
 * Uses ThatOpen's `web-ifc` WASM — a modern IFC 2x3/4 parser with
 * tessellator. On first use it fetches `web-ifc.wasm` (~5 MB) from
 * the app's `web-ifc/` directory; `scripts/copy-decoders.mjs` copies both
 * the single-threaded and multi-threaded variants out of `node_modules`
 * so air-gapped Nextcloud installs don't need CDN reachability.
 *
 * The IFC → Three.js bridge is hand-written because `web-ifc-three` has
 * been deprecated and its modern replacement (`@thatopen/components`) is
 * a heavy framework we don't need just for file loading. The bridge is
 * straightforward: stream all tessellated meshes, deinterleave positions
 * from the `[px,py,pz,nx,ny,nz]` vertex layout, apply the placed-geometry
 * transform, and attach the per-geometry color. One Three.js mesh per
 * (ifc element × geometry) instance, carrying its express ID in `userData.ifc`.
 * A shape the file places many times (a window, a column) is read and held once, and so is
 * each colour; both belong to the one load, since a comparison opens a second model.
 * Nothing else is read about an element here: its name, type, storey and properties are
 * read from the file by the Parts panel when it is first opened (ifcProperties.js), so
 * opening an IFC costs what it did before the panel existed.
 *
 * Memory: IfcAPI holds C++ state internally. We call `CloseModel` and
 * `geometry.delete()` on every emitted geometry to release the WASM-side
 * handle; forgetting either leaks in linear fashion.
 */
class IfcLoader extends BaseLoader {

	constructor() {
		super('IFCLoader', ['ifc'])
		this.ifcApi = null
		this.shapes = new Map()
		this.materials = new Map()
	}

	async loadModel(arrayBuffer, context) {
		this.ifcApi = await createIfcApi()

		const uint8 = new Uint8Array(arrayBuffer)
		let modelID

		try {
			// web-ifc has no error for a file that is no IFC: what it trips over says nothing
			// to a person. That it could not start, above, is not the file's fault
			let group
			try {
				modelID = this.ifcApi.OpenModel(uint8)
				group = this.buildGroup(modelID)
			} catch (error) {
				throw unreadable('IFC', error)
			}

			if (group.children.length === 0) {
				throw noGeometry('IFC', 'IFC file contained no tessellatable geometry')
			}

			this.logInfo('IFC model loaded successfully', {
				schemaVersion: this.ifcApi.GetModelSchema ? this.ifcApi.GetModelSchema(modelID) : 'unknown',
				meshes: group.children.length,
			})

			return this.processModel(group, context)
		} finally {
			// Free the WASM-side model regardless of success/failure.
			try { this.ifcApi.CloseModel(modelID) } catch { /* already closed */ }
		}
	}

	buildGroup(modelID) {
		const group = new THREE.Group()
		this.shapes.clear()
		this.materials.clear()

		// web-ifc's StreamAllMeshes yields a FlatMesh per IFC element; each
		// FlatMesh can carry multiple PlacedGeometry entries (body + holes
		// etc.). We create one Three.js mesh per placed geometry.
		this.ifcApi.StreamAllMeshes(modelID, (flatMesh) => {
			const placed = flatMesh.geometries
			const count = placed.size()
			for (let i = 0; i < count; i++) {
				const pg = placed.get(i)
				const mesh = this.buildPlacedMesh(modelID, pg, flatMesh.expressID)
				if (mesh) group.add(mesh)
			}
		})

		return group
	}

	buildPlacedMesh(modelID, placedGeometry, expressID) {
		const { geometryExpressID } = placedGeometry
		const mesh = new THREE.Mesh(this.shapeOf(modelID, geometryExpressID), this.materialOf(placedGeometry.color))

		// flatTransformation is a column-major 4×4 matrix per web-ifc docs.
		// THREE.Matrix4.fromArray expects column-major, so this maps 1:1.
		const matrix = new THREE.Matrix4().fromArray(placedGeometry.flatTransformation)
		mesh.applyMatrix4(matrix)

		mesh.name = `IFC_${expressID}_${geometryExpressID}`
		mesh.userData.ifc = { expressID, geometryExpressID }

		return mesh
	}

	/**
	 * @param {number} modelID - The open model
	 * @param {number} geometryExpressID - A shape's line in the file
	 * @return {THREE.BufferGeometry} The one geometry for it
	 */
	shapeOf(modelID, geometryExpressID) {
		if (!this.shapes.has(geometryExpressID)) {
			this.shapes.set(geometryExpressID, this.readShape(modelID, geometryExpressID))
		}
		return this.shapes.get(geometryExpressID)
	}

	readShape(modelID, geometryExpressID) {
		const geometry = this.ifcApi.GetGeometry(modelID, geometryExpressID)

		try {
			const vertexPtr = geometry.GetVertexData()
			const vertexSize = geometry.GetVertexDataSize()
			const indexPtr = geometry.GetIndexData()
			const indexSize = geometry.GetIndexDataSize()

			// Vertex layout from web-ifc: interleaved [px,py,pz,nx,ny,nz].
			// GetVertexArray returns a view over WASM memory — copy before
			// the geometry handle goes out of scope, otherwise the backing
			// buffer is freed out from under us.
			const interleaved = this.ifcApi.GetVertexArray(vertexPtr, vertexSize)
			const indices = new Uint32Array(this.ifcApi.GetIndexArray(indexPtr, indexSize))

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

			const threeGeom = new THREE.BufferGeometry()
			threeGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
			threeGeom.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
			threeGeom.setIndex(new THREE.BufferAttribute(indices, 1))
			return threeGeom
		} finally {
			// Always release the WASM geometry handle.
			try { geometry.delete() } catch { /* already freed */ }
		}
	}

	/**
	 * @param {{x: number, y: number, z: number, w: number}} [color] - A colour of the file
	 * @return {THREE.Material} The one material of that colour
	 */
	materialOf(color) {
		const { x, y, z, w } = color || { x: 0.8, y: 0.8, z: 0.8, w: 1 }
		const key = `${x},${y},${z},${w}`
		if (!this.materials.has(key)) {
			this.materials.set(key, this.createMaterial({
				// The file's are the colours of a screen, not three.js's linear ones
				color: new THREE.Color().setRGB(x, y, z, THREE.SRGBColorSpace),
				transparent: w < 1,
				opacity: w,
				side: THREE.DoubleSide,
			}))
		}
		return this.materials.get(key)
	}

}

export default IfcLoader
