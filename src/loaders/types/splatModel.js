/**
 * What every splat loader shares: refuse a file past this device's ceiling, read it with
 * Spark (splats/loadSplat.js) at this device's budget, and hand it to the viewer like any
 * other model. The page passes a Blob, streamed to Spark as it is; the thumbnailer an
 * ArrayBuffer, with its own budget.
 */
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { SPLAT_BUDGET } from '../../splats/limits.js'
import { loadSplat } from '../../splats/loadSplat.js'
import { sogUnpackedSize } from '../../splats/sogSize.js'
import { splatBudget, splatCeiling } from '../../splats/splatBudget.js'
import { EmptySplatError, SplatError, SplatTooLargeError } from '../../splats/splatErrors.js'
import { ERROR_TYPES, modelError } from '../../utils/error-handler.js'

/**
 * @param {import('../BaseLoader.js').BaseLoader} loader - The format's loader, for processModel
 * @param {Blob|ArrayBuffer} input - The file
 * @param {object} context - The loading context; `thumbnail` asks for the thumbnail budget
 * @return {Promise<object>} processModel's result
 */
export async function loadSplatModel(loader, input, context) {
	const size = input instanceof Blob ? input.size : input.byteLength
	const ceiling = splatCeiling()
	if (size > ceiling) {
		throw new SplatTooLargeError(size, ceiling)
	}
	const format = String(context.fileExtension).toLowerCase()
	const source = input instanceof Blob ? input : new Uint8Array(input)
	const unpacked = format === 'sog' ? await sogUnpackedSize(source) : null
	if (unpacked > ceiling) {
		throw new SplatTooLargeError(unpacked, ceiling, true)
	}
	let root
	try {
		root = await loadSplat(source, {
			format,
			budget: context.thumbnail ? SPLAT_BUDGET.thumbnail : splatBudget(),
			signal: context.abortController?.signal,
		})
	} catch (error) {
		if (error instanceof EmptySplatError) {
			throw modelError(ERROR_TYPES.EMPTY, t('threedviewer', 'This file holds no splats.'), error)
		}
		if (error instanceof SplatError) {
			throw modelError(ERROR_TYPES.PARSING, t('threedviewer', 'This splat couldn\'t be read.'), error)
		}
		throw error
	}
	return loader.processModel(root, context)
}
