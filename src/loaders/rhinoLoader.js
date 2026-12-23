import { Loader } from 'three'
import { Rhino3dmLoader } from './three/3DMLoader.js'
import { placeBlocks } from './rhinoBlocks.js'
import { fileColour, isColouredByParent, pointColoursToLinear, shadedMaterial } from './rhinoColours.js'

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
 * - A surface with no render material has the colour of its layer or its own, not the
 *   loader's white metal; inside a block it may be the instance's.
 * - Colours are read as the screen colours the file holds. The loader gives them to three.js
 *   as linear ones, which washes them out.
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
		this.shaded = new Map()
	}

	_createGeometry(data) {
		this.blockContents.clear()
		const object = super._createGeometry({ ...data, objects: data.objects.filter(({ objectType }) => objectType !== 'InstanceReference') })
		if (!placeBlocks(object, data, this.blockContents, (node, colour) => this.colourByParent(node, colour))) {
			this.onBlocksLeftOut()
		}
		this.blockContents.clear()
		hideAsAuthored(object)
		return object
	}

	_createMaterial(material, renderEnvironment) {
		const made = super._createMaterial(material, renderEnvironment)
		if (material !== undefined) {
			for (const colour of [made.color, made.emissive, made.specularColor]) {
				colour.convertSRGBToLinear()
			}
		}
		return made
	}

	_compareMaterials(material) {
		// Lines and points come here with a new material of their own, before the loader looks
		// for one like it among those already made, which are converted
		if ((material.isLineBasicMaterial || material.isPointsMaterial) && !material.vertexColors) {
			material.color.convertSRGBToLinear()
		}
		return super._compareMaterials(material)
	}

	_geometryFromData(data) {
		return pointColoursToLinear(super._geometryFromData(data))
	}

	_createObject(obj, material) {
		// A mesh coloured at its points keeps the loader's white, which leaves them as they are
		const isPlain = material === null || material?.name === Loader.DEFAULT_MATERIAL_NAME
		const shaded = isPlain && obj.attributes.drawColor && !hasPointColours(obj.geometry) ? this.shadedIn(obj.attributes.drawColor) : material
		const node = super._createObject(obj, shaded)
		if (node && obj.attributes.isInstanceDefinitionObject) {
			this.blockContents.set(obj.attributes.id, node)
		}
		return node
	}

	/**
	 * @param {{r: number, g: number, b: number}} colour - A colour of the file
	 * @return {import('three').Material} The one material for surfaces of that colour
	 */
	shadedIn(colour) {
		const key = `${colour.r},${colour.g},${colour.b}`
		if (!this.shaded.has(key)) {
			this.shaded.set(key, shadedMaterial(colour))
		}
		return this.shaded.get(key)
	}

	/**
	 * Give what is in a block the instance's colour, where it takes its parent's.
	 *
	 * @param {import('three').Object3D} node - A copy of an object of its definition
	 * @param {{r: number, g: number, b: number}} colour - The instance's
	 */
	colourByParent(node, colour) {
		if (!isColouredByParent(node.userData.attributes)) {
			return
		}
		if (node.isMesh && node.material.name === Loader.DEFAULT_MATERIAL_NAME && !node.material.vertexColors) {
			node.material = this.shadedIn(colour)
		} else if (node.isLine) {
			node.material = node.material.clone()
			node.material.color.copy(fileColour(colour))
		}
	}

}

/**
 * @param {?object} geometry - What the worker sends for one
 * @return {boolean} Whether its points have colours of their own
 */
function hasPointColours(geometry) {
	return Boolean(geometry?.color?.length || geometry?.data?.attributes?.color)
}
