import { BaseLoader } from '../BaseLoader.js'
import { loadSplatModel } from './splatModel.js'

/**
 * Gaussian splats in PlayCanvas's .sog, a zip of WebP pictures, read by Spark
 * (splats/loadSplat.js).
 */
class SogLoader extends BaseLoader {

	constructor() {
		super('SogLoader', ['sog'])
	}

	/**
	 * @param {Blob|ArrayBuffer} input - The file
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(input, context) {
		return loadSplatModel(this, input, { ...context, fileExtension: 'sog' })
	}

}

export default SogLoader
