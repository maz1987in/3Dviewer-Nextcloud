/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCurrentUser } from '@nextcloud/auth'
import { isPublicShare } from '../composables/usePublicShare.js'
import { foldPath } from '../loaders/usdCompanions.js'
import { userFilesUrl } from '../utils/davFiles.js'
import { gatherScadCompanions } from './scadCompanions.js'

/**
 * The files a design names, from the folders around it in the user's files. A design names
 * files of any kind, data tables among them, so they are read over WebDAV: the app's own
 * routes serve models and their textures only. On a public link nothing but the design is
 * shared, so nothing is asked for.
 *
 * @param {string} text - The design
 * @param {string} dirPath - Its folder
 * @return {Promise<{found: File[], missing: string[], skipped: string[]}>} The files, each
 *   with its path from the design's folder; none is called missing here, which is
 *   OpenSCAD's to say; and those past the most that are fetched
 */
export async function fetchScadDependencies(text, dirPath) {
	const userId = isPublicShare() ? null : getCurrentUser()?.uid
	if (!userId) {
		return { found: [], missing: [], skipped: [] }
	}
	const dir = String(dirPath ?? '').replace(/^\/+|\/+$/g, '')
	const { files, skipped } = await gatherScadCompanions(text, async (where) => {
		const path = foldPath(dir ? `${dir}/${where}` : where)
		if (path.startsWith('..')) {
			return null
		}
		const response = await fetch(userFilesUrl(userId, path), { credentials: 'same-origin' })
		return response.ok ? new File([await response.blob()], where.split('/').pop()) : null
	})
	return {
		found: files.map(({ path, file }) => Object.assign(file, { _relativePath: path })),
		missing: [],
		skipped,
	}
}
