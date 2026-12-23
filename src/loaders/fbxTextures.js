import { Texture, TextureLoader } from 'three'

/** Where three's FBXLoader puts a texture on a material */
const SLOTS = ['map', 'normalMap', 'bumpMap', 'specularMap', 'emissiveMap', 'alphaMap', 'aoMap', 'displacementMap', 'envMap']

/**
 * Loads the pictures an FBX names, from what the viewer has of them, and knows which
 * textures it has no picture for. FBXLoader asks for a texture and puts it on its
 * materials before any picture is decoded, so nothing about the texture itself says later
 * that the picture is missing.
 */
export class FbxTextureLoader extends TextureLoader {

	/**
	 * @param {THREE.LoadingManager} manager - The FBXLoader's own
	 * @param {(url: string) => ?string} resolve - Where a picture is loaded from, or null
	 *   when it is nowhere
	 */
	constructor(manager, resolve) {
		super(manager)
		this.resolve = resolve
		this.found = new Set()
	}

	load(url, onLoad, onProgress, onError) {
		const source = this.resolve(url)
		if (!source) {
			return new Texture()
		}
		const texture = super.load(source, onLoad, onProgress, onError)
		this.found.add(texture)
		return texture
	}

	/**
	 * Take the textures without a picture off a model's materials, each of which is then
	 * drawn as the file has it without that texture.
	 *
	 * @param {THREE.Object3D} object3D - What the FBXLoader made
	 */
	dropMissing(object3D) {
		object3D.traverse((child) => {
			for (const material of [child.material ?? []].flat()) {
				for (const slot of SLOTS) {
					if (!material[slot] || this.found.has(material[slot])) {
						continue
					}
					material[slot].dispose()
					material[slot] = null
					// Made see-through for the picture alone, which said where
					if (slot === 'alphaMap') {
						material.transparent = material.opacity < 1
					}
				}
			}
		})
	}

}
