/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Whether the open model may be offered as a file: exported, saved next to itself or sent to
 * a slicer. Not when it came from a colleague who turned the share's download off
 * (lib/Service/DownloadLimit.php), nor on a link that hides downloads. Nextcloud keeps to
 * the same; it is about what is offered, as a browser that shows a model has it.
 */

import { ref } from 'vue'
import { logger } from '../utils/logger.js'
import { mayDownload } from './usePublicShare.js'

/**
 * @return {{allowed: import('vue').Ref<boolean>, load: function(object): Promise<void>}} The
 *   answer for the model last asked about, and what asks
 */
export function useDownloadAllowed() {
	const allowed = ref(mayDownload())
	let latest = 0

	/**
	 * Ask the server about a model just opened. An answer for one since replaced is dropped,
	 * and a failed read leaves everything on, as for a model of the user's own.
	 *
	 * @param {object} settingsApi - from createFileSettingsApi()
	 */
	const load = async (settingsApi) => {
		const asked = ++latest
		let canDownload = true
		try {
			({ canDownload } = await settingsApi.get())
		} catch (error) {
			logger.warn('useDownloadAllowed', 'Could not read whether the model may be downloaded', error)
		}
		if (asked === latest) {
			allowed.value = mayDownload() && canDownload !== false
		}
	}

	return { allowed, load }
}
