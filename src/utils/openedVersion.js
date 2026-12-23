/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * An earlier version of a file, opened from the Versions tab of the Files sidebar.
 *
 * Nextcloud 33 and later hand the viewer the version itself: before 36 with no file id and
 * a date for a name, and from 36 with the file's id and a path ending in the version's
 * timestamp. Its WebDAV address, `versions/<user>/versions/<file id>/<timestamp>`, says
 * which bytes are meant and whose version it is.
 */

import { generateRemoteUrl } from '@nextcloud/router'
import { MULTI_FILE_FORMATS } from '../config/viewer-config.js'
import { fetchStatus } from '../thumbnails/thumbnailApi.js'
import { downloadError } from './error-handler.js'
import { logger } from './logger.js'

const ADDRESS = /\/dav\/versions\/[^/]+\/versions\/(\d+)\/\d+$/
const PATH = /^\/versions\/[^/]+\/versions\/(\d+)\/\d+$/

/**
 * @typedef {object} OpenedVersion
 * @property {number} fileId - The file it is a version of
 * @property {string} url - Where its bytes are
 */

/**
 * The version the viewer was given to show.
 *
 * @param {object} file - What the viewer was given
 * @param {string} [file.source] - Its WebDAV address
 * @param {string} [file.davPath] - The same, as some versions pass it
 * @param {string} [file.filename] - Its path
 * @return {?OpenedVersion} Null for a file as it is now
 */
export function versionOf({ source, davPath, filename }) {
	for (const address of [source, davPath]) {
		const match = ADDRESS.exec(address ?? '')
		if (match) {
			return { fileId: Number(match[1]), url: address }
		}
	}
	const match = PATH.exec(filename ?? '')
	return match && {
		fileId: Number(match[1]),
		url: generateRemoteUrl('dav') + filename.split('/').map(encodeURIComponent).join('/'),
	}
}

/**
 * The file's name in a download's Content-Disposition, which Nextcloud writes percent-encoded.
 *
 * @param {?string} header - The header
 * @return {string} The name, or '' when the header gives none
 */
export function nameFromDisposition(header) {
	const name = /filename\*=UTF-8''([^;]+)/i.exec(header ?? '')?.[1] ?? /filename="([^"]*)"/i.exec(header ?? '')?.[1] ?? ''
	try {
		return decodeURIComponent(name)
	} catch {
		return name
	}
}

/**
 * Start a version's download, and learn the file's own name, which says the format, and for
 * a format that names other files its folder: those files are today's, as Nextcloud keeps
 * versions per file, not per folder.
 *
 * @param {OpenedVersion} version - The version
 * @param {object} [options] - Options
 * @param {AbortSignal} [options.signal] - Stops the download
 * @return {Promise<{response: Response, path: string}>} The answer, its body not read yet,
 *   and the file's path, or its name alone when only that is needed
 */
export async function downloadVersion({ fileId, url }, { signal } = {}) {
	const response = await fetch(url, { signal })
	if (!response.ok) {
		throw downloadError(response.status, `Failed to fetch the version: ${response.status} ${response.statusText}`)
	}
	const name = nameFromDisposition(response.headers.get('content-disposition'))
	if (!MULTI_FILE_FORMATS.includes(name.split('.').pop().toLowerCase())) {
		return { response, path: name }
	}
	let dir = ''
	try {
		dir = (await fetchStatus([fileId])).get(fileId)?.dir ?? ''
	} catch (error) {
		logger.warn('openedVersion', 'Could not learn the folder of a version\'s file', error)
	}
	return { response, path: `${dir.replace(/\/+$/, '')}/${name}` }
}
