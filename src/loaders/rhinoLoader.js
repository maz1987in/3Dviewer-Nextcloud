import { Rhino3dmLoader } from './three/3DMLoader.js'
import { placeBlocks } from './rhinoBlocks.js'

/**
 * three.js's Rhino3dmLoader, showing a model as Rhino does. The app's own changes are here
 * rather than in its copy of the loader, which stays as three.js wrote it.
 *
 * - Block instances are placed by placeBlocks: the loader is not given them, so its own step
 *   finds none, and the nodes it makes for what is inside a definition are caught as it
 *   makes them, since it would drop them.
 */
export class RhinoLoader extends Rhino3dmLoader {

	/**
	 * @param {() => void} [onBlocksLeftOut] - Called when blocks nested in a circle, or
	 *   beyond the limit, were left out
	 */
	constructor(onBlocksLeftOut = () => {}) {
		super()
		this.onBlocksLeftOut = onBlocksLeftOut
		this.blockContents = new Map()
	}

	_createGeometry(data) {
		this.blockContents.clear()
		const object = super._createGeometry({ ...data, objects: data.objects.filter(({ objectType }) => objectType !== 'InstanceReference') })
		if (!placeBlocks(object, data, this.blockContents)) {
			this.onBlocksLeftOut()
		}
		this.blockContents.clear()
		return object
	}

	_createObject(obj, material) {
		const node = super._createObject(obj, material)
		if (node && obj.attributes.isInstanceDefinitionObject) {
			this.blockContents.set(obj.attributes.id, node)
		}
		return node
	}

}
