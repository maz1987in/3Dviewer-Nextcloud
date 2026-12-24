/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translatePlural as n } from '@nextcloud/l10n'

/**
 * What both viewers say of a drawing's sheets, so that a title block isn't looked for in vain.
 *
 * @param {number} [count] - How many aren't shown (drawing.js's sheetsNotShown)
 * @return {string} The sentence, or nothing when there are none
 */
export function sheetsNote(count) {
	return count > 0
		? n('threedviewer', 'This drawing also has %n sheet laid out for printing, which isn\'t shown here.', 'This drawing also has %n sheets laid out for printing, which aren\'t shown here.', count)
		: ''
}
