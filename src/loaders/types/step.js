import { BaseLoader } from '../BaseLoader.js'
import { withCadReader } from '../../cad/readCad.js'
import { buildGroupFromOccResult } from '../occt-runtime.js'
import { attachStepProducts } from '../stepProducts.js'

/**
 * STEP (ISO 10303) loader.
 *
 * Delegates parsing + tessellation to the shared occt-import-js runtime.
 * The two extensions `.step` and `.stp` resolve to this same loader. What the file says
 * about each product (its number, revision and attributes) is read from its text and kept
 * on the parts OCCT names after it, for the Parts panel.
 */
class StepLoader extends BaseLoader {

	constructor() {
		super('STEPLoader', ['step', 'stp'])
	}

	async loadModel(arrayBuffer, context) {
		const result = await withCadReader('occt', { signal: context?.abortController?.signal }, (read) => read({
			format: 'step',
			bytes: new Uint8Array(arrayBuffer),
			// A thumbnail shows no part's data: its file is not read again for it
			products: !context?.thumbnail,
		}))
		const group = buildGroupFromOccResult(result, this.loaderName, 'STEP')
		if (result.products) {
			attachStepProducts(group, result.products)
		}

		this.logInfo('STEP model loaded successfully', {
			meshes: result.meshes.length,
		})

		return this.processModel(group, context)
	}

}

export default StepLoader
