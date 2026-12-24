import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js'
import { BaseLoader, companionLoadingManager, requestedFileNames } from '../BaseLoader.js'
import { noGeometry, unreadable } from '../../utils/error-handler.js'
import { decodeTextFromBuffer } from '../../utils/fileHelpers.js'

/**
 * DAE (Collada) loader class
 */
class DaeLoader extends BaseLoader {

	constructor() {
		super('DAELoader', ['dae'])
		this.loader = null
	}

	/**
	 * Load DAE model
	 * @param {ArrayBuffer} arrayBuffer - File data
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(arrayBuffer, context) {
		const { additionalFiles = [] } = context

		// Convert ArrayBuffer to text for XML parsing
		const text = decodeTextFromBuffer(arrayBuffer)

		// Set up texture loading from dependencies (data URIs for CSP)
		const dataUriMap = new Map()
		if (additionalFiles.length > 0) {
			for (const file of additionalFiles) {
				const fileName = file.name.split(/[/\\]/).pop().toLowerCase()
				if (/\.(jpg|jpeg|png|gif|bmp|webp)$/i.test(fileName)) {
					try {
						const dataUri = await new Promise((resolve, reject) => {
							const reader = new FileReader()
							reader.onload = () => resolve(reader.result)
							reader.onerror = reject
							reader.readAsDataURL(file)
						})
						dataUriMap.set(fileName, dataUri)
					} catch (e) {
						this.logWarning('Failed to convert texture to data URI', { fileName })
					}
				}
			}
		}

		// By name: an <init_from> may be C:\textures\wood.png or a percent-encoded file:
		// URL, and its companion was fetched by its bare, decoded name. An image that is
		// none of the companions is not requested (see unmatchedResourceUrl), so a model
		// cannot make the viewer's browser contact a host of its choosing
		const loadingManager = companionLoadingManager((url) => {
			for (const textureName of requestedFileNames(url)) {
				const dataUri = dataUriMap.get(textureName.toLowerCase())
				if (dataUri) {
					this.logInfo('Loading DAE texture from dependencies', { textureName })
					return dataUri
				}
			}
			return null
		})

		// Create Collada loader
		this.loader = new ColladaLoader(loadingManager)

		// Parse the DAE content
		// ColladaLoader returns null for XML that does not parse, and throws on XML that is
		// not COLLADA
		let collada
		try {
			collada = this.loader.parse(text)
		} catch (error) {
			throw unreadable('DAE', error)
		}
		if (!collada) {
			throw unreadable('DAE', 'The XML in this DAE file does not parse')
		}

		// Get the scene from the parsed DAE
		const daeScene = collada.scene

		if (!daeScene || daeScene.children.length === 0) {
			throw noGeometry('DAE', 'No scene found in DAE file')
		}

		// The file says which way is up, and is Y-up, as three.js is, when it does not.
		// ColladaLoader turns a Z-up scene itself, but not one with a space around the value,
		// nor an X-up one, whose right is -Y
		const upAxis = text.match(/<up_axis>\s*([XYZ]_UP)\s*<\/up_axis>/)?.[1]
		daeScene.rotation.set(upAxis === 'Z_UP' ? -Math.PI / 2 : 0, 0, upAxis === 'X_UP' ? Math.PI / 2 : 0)

		// Access animations through scene.animations (new way) to avoid deprecation warning
		// Do not access collada.animations directly as it triggers deprecation warnings
		const animations = daeScene.animations || []

		this.logInfo('DAE model loaded successfully', {
			animations: animations.length,
		})

		// Process the result
		const result = this.processModel(daeScene, context)

		// Add animations if available
		if (animations.length > 0) {
			result.animations = animations
		}

		return result
	}

}

// Export the class as default so the registry can instantiate it
export default DaeLoader
