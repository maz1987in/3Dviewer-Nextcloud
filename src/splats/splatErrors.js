/**
 * Why a splat can't be shown. The words the person reads are the loader's
 * (loaders/types/splatModel.js); Spark's own errors are English and internal, so they
 * travel as the cause, for the log.
 */
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { formatBytes } from '../utils/validation.js'

/** Spark could not read the file. */
export class SplatError extends Error {

	/**
	 * @param {unknown} cause - Spark's error
	 */
	constructor(cause) {
		super('Spark could not read the splat', { cause })
		this.name = 'SplatError'
	}

}

/** The file reads, and holds no splats. */
export class EmptySplatError extends Error {

	constructor() {
		super('The file holds no splats')
		this.name = 'EmptySplatError'
	}

}

/** Past this device's ceiling (limits.js SPLAT_CEILING), refused before it is read. */
export class SplatTooLargeError extends Error {

	/**
	 * @param {number} size - The file's size, in bytes
	 * @param {number} ceiling - The largest this device opens
	 * @param {boolean} [unpacked] - Whether the size is what the file unpacks to, not its own
	 */
	constructor(size, ceiling, unpacked = false) {
		const sizes = { size: formatBytes(size), limit: formatBytes(ceiling) }
		super(unpacked
			? t('threedviewer', 'This splat takes {size} once unpacked. The viewer opens splats up to {limit} on this device.', sizes)
			: t('threedviewer', 'This splat is {size}. The viewer opens splats up to {limit} on this device.', sizes))
		this.name = 'SplatTooLargeError'
		// ERROR_TYPES.MEMORY, for the error box: utils/error-handler.js is not imported into
		// the splat chunk for one string
		this.type = 'memory'
	}

}
