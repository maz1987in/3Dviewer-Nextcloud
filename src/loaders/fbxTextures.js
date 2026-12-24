import { Texture, TextureLoader } from 'three'
import { requestedFileNames } from './BaseLoader.js'

/** Where three's FBXLoader puts a texture on a material */
const SLOTS = ['map', 'normalMap', 'bumpMap', 'specularMap', 'emissiveMap', 'alphaMap', 'aoMap', 'displacementMap', 'envMap']

/**
 * Loads the pictures an FBX names, from what the viewer has of them, and knows which
 * textures have none to show: it is missing, damaged, or in a format browsers don't
 * decode. FBXLoader asks for a texture and puts it on its materials before any picture is
 * decoded, so nothing about the texture itself says so.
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
		this.loading = []
		// What to call each texture without a picture
		this.missing = new Set()
	}

	load(url, onLoad, onProgress, onError) {
		const source = this.resolve(url)
		if (!source) {
			this.missing.add(requestedFileNames(url)[0])
			return new Texture()
		}
		let texture
		this.loading.push(new Promise((resolve) => {
			texture = super.load(source, (loaded) => {
				onLoad?.(loaded)
				resolve()
			}, onProgress, (error) => {
				this.found.delete(texture)
				// A picture the FBX carries itself is known here by the texture's name alone
				this.missing.add(/^(blob|data):/i.test(url) ? texture.name || 'FBX' : requestedFileNames(url)[0])
				onError?.(error)
				resolve()
			})
		}))
		this.found.add(texture)
		return texture
	}

	/**
	 * Take the textures without a picture off a model's materials, each of which is then
	 * drawn as the file has it without that texture.
	 *
	 * @param {THREE.Object3D} object3D - What the FBXLoader made
	 * @return {Promise<void>} Settled once every picture is there or known not to be
	 */
	async dropMissing(object3D) {
		await Promise.all(this.loading)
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
