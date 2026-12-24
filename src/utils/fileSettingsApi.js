/**
 * The routes for a model's shared settings, signed in and on a public link.
 *
 * `@nextcloud/axios` attaches the request token, which the signed-in routes require.
 */

import axios from '@nextcloud/axios'
import { generateOcsUrl, generateUrl } from '@nextcloud/router'
import { FILE_UNITS } from './sourceUnits.js'
import { UPS } from '../pointclouds/upValues.js'

/**
 * @param {object} data - A response body
 * @param {boolean} readOnly - Whether the caller is on a public link
 * @return {{canEdit: boolean, canDownload: boolean, unit: ?string, up: ?string}} The answer, with
 *   anything unknown dropped; `canDownload` is false for a file received from someone who turned
 *   its download off
 */
function settingsFrom(data, readOnly) {
	const unit = data?.unit
	return {
		canEdit: !readOnly && data?.canEdit === true,
		canDownload: data?.canDownload !== false,
		unit: typeof unit === 'string' && Object.hasOwn(FILE_UNITS, unit) ? unit : null,
		up: UPS.includes(data?.up) ? data.up : null,
	}
}

/**
 * @param {object} options - API configuration
 * @param {number|string} options.fileId - the model's file id
 * @param {?string} [options.shareToken] - set on a public share page
 * @return {object} the API client
 */
export function createFileSettingsApi({ fileId, shareToken = null }) {
	const base = generateUrl('/apps/threedviewer/api/file-settings/{fileId}', { fileId })
	const readOnly = shareToken !== null
	// The answer on its way: the unit, the direction and whether the model may be downloaded are
	// each asked for as it opens
	let asking = null

	const ask = async () => {
		if (readOnly) {
			const url = generateOcsUrl('apps/threedviewer/public/file-settings/{token}/{fileId}', { token: shareToken, fileId })
			const { data } = await axios.get(url, { headers: { 'OCS-APIRequest': 'true' } })
			return settingsFrom(data, true)
		}
		const { data } = await axios.get(base)
		return settingsFrom(data, false)
	}

	return {
		readOnly,

		get() {
			asking ??= ask().finally(() => { asking = null })
			return asking
		},

		/**
		 * @param {?string} unit - A key of FILE_UNITS, or null for the format's default
		 * @return {Promise<{canEdit: boolean, unit: ?string, up: ?string}>} What the server now holds
		 */
		async setUnit(unit) {
			if (readOnly) {
				throw new Error('The unit is read-only on a public link')
			}
			const { data } = await axios.put(base, { unit })
			return settingsFrom(data, false)
		},

		/**
		 * @param {?string} up - One of UPS, or null for the format's default
		 * @return {Promise<{canEdit: boolean, unit: ?string, up: ?string}>} What the server now holds
		 */
		async setUp(up) {
			if (readOnly) {
				throw new Error('Which way is up is read-only on a public link')
			}
			const { data } = await axios.put(base, { up })
			return settingsFrom(data, false)
		},
	}
}
