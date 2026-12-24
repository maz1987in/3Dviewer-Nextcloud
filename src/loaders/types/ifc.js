import * as THREE from 'three'
import { withCadReader } from '../../cad/readCad.js'
import { BaseLoader } from '../BaseLoader.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'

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
 * a heavy framework we don't need just for file loading. The bridge has two
 * halves: `src/cad/ifcReader.js` streams the tessellated meshes out of web-ifc,
 * in a worker, as cutting the openings into a building's walls takes long, and this
 * builds the scene of them. One Three.js mesh per
 * (ifc element × geometry) instance, carrying its express ID in `userData.ifc`.
 * A shape the file places many times (a window, a column) is read and held once, and so is
 * each colour; both belong to the one load, since a comparison opens a second model.
 * Nothing else is read about an element here: its name, type, storey and properties are
 * read from the file by the Parts panel when it is first opened (ifcProperties.js), so
 * opening an IFC costs what it did before the panel existed.
 */
class IfcLoader extends BaseLoader {

	constructor() {
		super('IFCLoader', ['ifc'])
	}

	async loadModel(arrayBuffer, context) {
		const result = await withCadReader('ifc', { signal: context?.abortController?.signal }, (read) => read({ bytes: new Uint8Array(arrayBuffer) }))
		if (result.failure !== undefined) {
			// web-ifc has no error for a file that is no IFC: what it trips over says nothing
			// to a person
			throw unreadable('IFC', result.failure)
		}
		const group = this.buildGroup(result)

		if (group.children.length === 0) {
			throw noGeometry('IFC', 'IFC file contained no tessellatable geometry')
		}

		this.logInfo('IFC model loaded successfully', {
			schemaVersion: result.schema,
			meshes: group.children.length,
		})

		return this.processModel(group, context)
	}

	/**
	 * @param {object} result - What readIfc gives
	 * @param {Map<number, object>} result.shapes - The file's shapes, by their line in it
	 * @param {object[]} result.colours - Its colours
	 * @param {object} result.places - Where each shape is drawn, for which element
	 * @return {THREE.Group} One mesh a place
	 */
	buildGroup({ shapes, colours, places }) {
		const group = new THREE.Group()
		const geometries = new Map([...shapes].map(([id, shape]) => [id, this.geometryOf(shape)]))
		const materials = colours.map((colour) => this.materialOf(colour))

		for (let i = 0; i < places.colours.length; i++) {
			const [expressID, geometryExpressID] = places.ids.subarray(i * 2, i * 2 + 2)
			const mesh = new THREE.Mesh(geometries.get(geometryExpressID), materials[places.colours[i]])

			// web-ifc's matrix is column-major, as THREE.Matrix4.fromArray expects
			mesh.applyMatrix4(new THREE.Matrix4().fromArray(places.matrices, i * 16))

			mesh.name = `IFC_${expressID}_${geometryExpressID}`
			mesh.userData.ifc = { expressID, geometryExpressID }
			group.add(mesh)
		}

		return group
	}

	/**
	 * @param {{positions: Float32Array, normals: Float32Array, indices: Uint32Array}} shape - A shape of the file
	 * @return {THREE.BufferGeometry} It, to draw
	 */
	geometryOf({ positions, normals, indices }) {
		const geometry = new THREE.BufferGeometry()
		geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
		geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
		geometry.setIndex(new THREE.BufferAttribute(indices, 1))
		return geometry
	}

	/**
	 * @param {{x: number, y: number, z: number, w: number}} colour - A colour of the file
	 * @return {THREE.Material} What a part of that colour is drawn with
	 */
	materialOf({ x, y, z, w }) {
		return this.createMaterial({
			// The file's are the colours of a screen, not three.js's linear ones
			color: new THREE.Color().setRGB(x, y, z, THREE.SRGBColorSpace),
			transparent: w < 1,
			opacity: w,
			side: THREE.DoubleSide,
		})
	}

}

export default IfcLoader
