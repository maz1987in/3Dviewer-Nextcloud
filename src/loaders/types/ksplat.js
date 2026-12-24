import { BaseLoader } from '../BaseLoader.js'
import { loadSplatModel } from './splatModel.js'

/**
 * Gaussian splats in GaussianSplats3D's .ksplat, read by Spark (splats/loadSplat.js).
 */
class KsplatLoader extends BaseLoader {

	constructor() {
		super('KsplatLoader', ['ksplat'])
	}

	/**
	 * @param {Blob|ArrayBuffer} input - The file
	 * @param {object} context - Loading context
	 * @return {Promise<object>} Load result
	 */
	async loadModel(input, context) {
		return loadSplatModel(this, input, { ...context, fileExtension: 'ksplat' })
	}

}

export default KsplatLoader
