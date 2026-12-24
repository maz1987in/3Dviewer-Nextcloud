/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCurrentUser } from '@nextcloud/auth'
import { getPublicShareContext } from '../composables/usePublicShare.js'
import { foldPath } from '../loaders/usdCompanions.js'
import { publicFilesUrl, userFilesUrl } from '../utils/davFiles.js'
import { gatherScadCompanions } from './scadCompanions.js'

/**
 * Where the files around a design are read from: the user's files, or the folder a public
 * link shares, which whoever has the link can open anyway. A link to the design alone
 * shares nothing beside it, so there nothing is asked for; nor in an embed, which shows
 * one file.
 *
 * @return {?function(string): string} The WebDAV URL of a path, from the user's root or
 *   the link's folder; null where nothing is to be read
 */
export function filesUrl() {
	const share = getPublicShareContext()
	if (share) {
		return share.isSingleFile === false && !share.embed ? (path) => publicFilesUrl(share.token, path) : null
	}
	const userId = getCurrentUser()?.uid
	return userId ? (path) => userFilesUrl(userId, path) : null
}

/**
 * The files a design names, from the folders around it. A design names files of any kind,
 * data tables among them, so they are read over WebDAV, with Nextcloud's own checks: the
 * app's own routes serve models and their textures only.
 *
 * @param {string} text - The design
 * @param {string} dirPath - Its folder: from the user's root, or on a public link from the
 *   folder it shares
 * @param {import('../loaders/multiFileHelpers.js').CompanionLoad} [load] - The load they are for
 * @return {Promise<{found: File[], missing: string[], skipped: string[]}>} The files, each
 *   with its path from the design's folder; none is called missing here, which is
 *   OpenSCAD's to say; and those past the most that are fetched
 */
export async function fetchScadDependencies(text, dirPath, { signal, onReceived } = {}) {
	const urlOf = filesUrl()
	if (!urlOf) {
		return { found: [], missing: [], skipped: [] }
	}
	const dir = String(dirPath ?? '').replace(/^\/+|\/+$/g, '')
	const { files, skipped } = await gatherScadCompanions(text, async (where) => {
		const path = foldPath(dir ? `${dir}/${where}` : where)
		if (path.startsWith('..')) {
			return null
		}
		const response = await fetch(urlOf(path), { credentials: 'same-origin', signal })
		if (!response.ok) {
			return null
		}
		const blob = await response.blob()
		onReceived?.(blob.size)
		return new File([blob], where.split('/').pop())
	})
	return {
		found: files.map(({ path, file }) => Object.assign(file, { _relativePath: path })),
		missing: [],
		skipped,
	}
}
