import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { BaseLoader } from '../BaseLoader.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'

/**
 * STL loader class
 */
class StlLoader extends BaseLoader {

	constructor() {
		super('STLLoader', ['stl'])
		this.loader = null
	}

	/**
	 * Load STL model
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		const { THREE } = context

		// Create STL loader
		this.loader = new STLLoader()

		// Parse the STL geometry; three.js's own error, such as a binary STL cut short, says
		// what broke in English
		let geometry
		try {
			geometry = this.loader.parse(arrayBuffer)
		} catch (error) {
			throw unreadable('STL', error)
		}

		if (!geometry || geometry.attributes.position.count === 0) {
			throw noGeometry('STL', 'No valid geometry found in STL file')
		}

		// The normals the file gives are not used: many programs write them as 0 0 0, which
		// draws the model black, and others against the winding. STL has no shared corners, so
		// these are the faces' own
		geometry.computeVertexNormals()

		// Create material with STL-specific defaults
		const material = this.createMaterial({
			side: THREE.DoubleSide, // STL files often need double-sided rendering
			...this.ownColours(geometry),
		})

		// Create mesh
		const mesh = this.createMesh(geometry, material)

		// STL files are often exported with Z-up coordinate system
		// Rotate to Y-up (Three.js standard) by rotating -90° around X-axis
		mesh.rotation.x = -Math.PI / 2

		this.logInfo('STL model loaded successfully', {
			vertices: geometry.attributes.position.count,
			faces: geometry.attributes.position.count / 3,
		})

		// Process the result
		return this.processModel(mesh, context)
	}

	/**
	 * What the material needs to show the colours of a binary STL whose header says it has
	 * them (`COLOR=`), as Materialise Magics writes
	 *
	 * @param {THREE.BufferGeometry} geometry - Parsed geometry
	 * @return {object} Material options, none for a file without colours
	 */
	ownColours(geometry) {
		// Faces that are all 0 are ones a program left blank, not a black model
		if (!geometry.hasColors || !geometry.attributes.color.array.some((value) => value > 0)) {
			return {}
		}
		const { alpha } = geometry
		// An alpha of 0 is one left blank too
		const seeThrough = alpha > 0 && alpha < 1
		return { color: 0xffffff, vertexColors: true, ...(seeThrough ? { transparent: true, opacity: alpha } : {}) }
	}

}

// Export the class as default so the registry can instantiate it
export default StlLoader
