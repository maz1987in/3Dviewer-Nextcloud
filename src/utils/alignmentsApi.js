/**
 * The routes for Align's fits saved with a model, one pair at a time: the model and another
 * Nextcloud file (`file-<id>`), or one of the model's own versions (`version-<id>`). Signed in
 * only; `@nextcloud/axios` attaches the request token the routes require.
 */

import axios from '@nextcloud/axios'
import { generateUrl } from '@nextcloud/router'

/**
 * @param {number|string} fileId - The open model's file id
 * @param {string} withKey - The pair, from alignmentKey
 * @return {string} The pair's route
 */
const pairUrl = (fileId, withKey) => generateUrl('/apps/threedviewer/api/file-settings/{fileId}/alignments/{withKey}', { fileId, withKey })

/**
 * What a compared model is to the open one, as a saved fit names it.
 *
 * @param {object} compared - The comparison
 * @param {?string} compared.source - Compare's comparisonSource: 'file' or 'version'
 * @param {?(number|string)} [compared.fileId] - The other file's id
 * @param {?string} [compared.versionId] - The version's id, its timestamp in seconds
 * @return {?string} `file-<id>` or `version-<id>`; null for a model with no Nextcloud file
 */
export function alignmentKey({ source, fileId = null, versionId = null }) {
	const id = source === 'file' ? fileId : (source === 'version' ? versionId : null)
	return /^[1-9][0-9]{0,17}$/.test(String(id ?? '')) ? `${source}-${id}` : null
}

/**
 * @param {object} data - A response body
 * @return {{canEdit: boolean, alignment: ?{matrix: number[], medianMm: number, openScale: number}}} The
 *   answer, with a fit that is not sixteen finite numbers, a size and a scale dropped
 */
function answerFrom(data) {
	const fit = data?.alignment
	const matrix = Array.isArray(fit?.matrix) && fit.matrix.length === 16 && fit.matrix.every(Number.isFinite) ? fit.matrix : null
	const medianMm = Number.isFinite(fit?.medianMm) && fit.medianMm >= 0 ? fit.medianMm : null
	const openScale = Number.isFinite(fit?.openScale) && fit.openScale > 0 ? fit.openScale : null
	return {
		canEdit: data?.canEdit === true,
		alignment: matrix && medianMm !== null && openScale !== null ? { matrix, medianMm, openScale } : null,
	}
}

/**
 * The fit saved for a pair, and whether the caller may change it. A pair the caller cannot
 * open answers as none saved.
 *
 * @param {number|string} fileId - The open model's file id
 * @param {string} withKey - The pair, from alignmentKey
 * @return {Promise<{canEdit: boolean, alignment: ?{matrix: number[], medianMm: number}}>} The answer
 */
export async function fetchAlignment(fileId, withKey) {
	try {
		const { data } = await axios.get(pairUrl(fileId, withKey))
		return answerFrom(data)
	} catch (error) {
		if (error?.response?.status === 404) {
			return { canEdit: false, alignment: null }
		}
		throw error
	}
}

/**
 * Save a fit for a pair, replacing one saved before.
 *
 * @param {number|string} fileId - The open model's file id
 * @param {string} withKey - The pair, from alignmentKey
 * @param {object} fit - Align's fit
 * @param {number[]} fit.matrix - Sixteen numbers, column-major, from the compared model's
 *   millimetres to the open model's
 * @param {number} fit.medianMm - Half the points were within this, in millimetres
 * @param {number} fit.openScale - Millimetres in one unit of the open model's root
 * @return {Promise<{canEdit: boolean, alignment: ?{matrix: number[], medianMm: number, openScale: number}}>} What is now saved
 */
export async function saveAlignment(fileId, withKey, { matrix, medianMm, openScale }) {
	const { data } = await axios.put(pairUrl(fileId, withKey), { matrix, medianMm, openScale })
	return answerFrom(data)
}

/**
 * Forget the fit saved for a pair.
 *
 * @param {number|string} fileId - The open model's file id
 * @param {string} withKey - The pair, from alignmentKey
 * @return {Promise<void>} Settled once it is gone
 */
export async function forgetAlignment(fileId, withKey) {
	await axios.delete(pairUrl(fileId, withKey))
}
