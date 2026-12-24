/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { isModelError, outOfMemory, tooLarge } from '../utils/error-handler.js'

/**
 * The toast for a file that could not be opened to compare with. It says why when the error
 * was worded for a person; anything else, a status or a loader's English, is for the log.
 *
 * @param {string} path - The file picked
 * @param {unknown} error - What stopped it
 * @return {{type: string, title: string, message: (string|undefined), timeout: number}} The toast
 */
export function comparisonFailed(path, error) {
	const why = outOfMemory(error) ? tooLarge(error) : error
	return {
		type: 'error',
		title: t('threedviewer', 'Couldn\'t open {name} to compare', { name: path.split('/').pop() }, undefined, { escape: false, sanitize: false }),
		message: isModelError(why) && !why.loaderName ? why.message : undefined,
		timeout: 8000,
	}
}
