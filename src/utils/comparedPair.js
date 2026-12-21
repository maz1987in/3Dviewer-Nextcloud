/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The pair compared, named once for what is kept per pair: a saved fit (alignmentsApi) and the
 * Changes sizes (changesSizes). A module of its own, so the viewer can name a pair without
 * loading the fit's API.
 */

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
