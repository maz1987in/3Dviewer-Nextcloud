import { BaseLoader } from '../BaseLoader.js'
import { withCadReader } from '../../cad/readCad.js'
import { buildGroupFromOccResult } from '../occt-runtime.js'

/**
 * BREP loader — OpenCascade's native B-Rep text format.
 *
 * Used by FreeCAD, Salome, and anything built on OCCT. Extensions `.brep`
 * and `.brp` both resolve here.
 */
class BrepLoader extends BaseLoader {

	constructor() {
		super('BREPLoader', ['brep', 'brp'])
	}

	async loadModel(arrayBuffer, context) {
		const result = await withCadReader('occt', { signal: context?.abortController?.signal }, (read) => read({ format: 'brep', bytes: new Uint8Array(arrayBuffer) }))
		const group = buildGroupFromOccResult(result, this.loaderName, 'BREP')

		this.logInfo('BREP model loaded successfully', {
			meshes: result.meshes.length,
		})

		return this.processModel(group, context)
	}

}

export default BrepLoader
