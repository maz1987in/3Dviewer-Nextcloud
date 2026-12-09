import { BaseLoader } from '../BaseLoader.js'
import { getOcct, buildGroupFromOccResult } from '../occt-runtime.js'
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
		const occt = await getOcct()
		const result = occt.ReadStepFile(new Uint8Array(arrayBuffer), null)
		const group = buildGroupFromOccResult(result, this.loaderName, 'STEP')
		// A thumbnail shows no part's data: its file is not read again for it
		if (!context?.thumbnail) {
			try {
				attachStepProducts(group, arrayBuffer)
			} catch (error) {
				// The model is shown without its product data, as before it was read
				this.logWarning('Could not read the STEP products', { error: error.message })
			}
		}

		this.logInfo('STEP model loaded successfully', {
			meshes: result.meshes.length,
		})

		return this.processModel(group, context)
	}

}

export default StepLoader
