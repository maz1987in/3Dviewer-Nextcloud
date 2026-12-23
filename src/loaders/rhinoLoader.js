import { Rhino3dmLoader } from './three/3DMLoader.js'
import { placeBlocks } from './rhinoBlocks.js'

/**
 * Hide what its author hid object by object; the loader goes by layers alone. A file in
 * which that leaves nothing to see is shown whole, as a FreeCAD document is, since an empty
 * view would look like a file that failed to open.
 *
 * @param {import('three').Object3D} root - The model
 */
function hideAsAuthored(root) {
	const hidden = []
	root.traverse((node) => {
		// A locked object has `visible` true: it can be seen, and only not chosen
		if (node.visible && node.userData.attributes?.visible === false) {
			hidden.push(node)
		}
	})
	hidden.forEach((node) => { node.visible = false })

	let seen = false
	root.traverseVisible((node) => { seen ||= Boolean(node.isMesh || node.isLine || node.isPoints || node.isSprite) })
	if (!seen) {
		hidden.forEach((node) => { node.visible = true })
	}
}

/**
 * three.js's Rhino3dmLoader, showing a model as Rhino does. The app's own changes are here
 * rather than in its copy of the loader, which stays as three.js wrote it.
 *
 * - Block instances are placed by placeBlocks: the loader is not given them, so its own step
 *   finds none, and the nodes it makes for what is inside a definition are caught as it
 *   makes them, since it would drop them.
 * - An object or block instance hidden with Rhino's Hide starts hidden (hideAsAuthored).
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
		hideAsAuthored(object)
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
