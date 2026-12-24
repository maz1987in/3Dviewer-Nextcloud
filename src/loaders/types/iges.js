import { BaseLoader } from '../BaseLoader.js'
import { withCadReader } from '../../cad/readCad.js'
import { buildGroupFromOccResult } from '../occt-runtime.js'

/**
 * IGES (Initial Graphics Exchange Specification) loader.
 *
 * Older sibling of STEP — same OCCT pipeline. Extensions `.iges` and
 * `.igs` both resolve here.
 */
class IgesLoader extends BaseLoader {

	constructor() {
		super('IGESLoader', ['iges', 'igs'])
	}

	async loadModel(arrayBuffer, context) {
		const result = await withCadReader('occt', { signal: context?.abortController?.signal }, (read) => read({ format: 'iges', bytes: new Uint8Array(arrayBuffer) }))
		const group = buildGroupFromOccResult(result, this.loaderName, 'IGES')

		this.logInfo('IGES model loaded successfully', {
			meshes: result.meshes.length,
		})

		return this.processModel(group, context)
	}

}

export default IgesLoader
