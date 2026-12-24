/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The notice for a design OpenSCAD drew while reporting errors or warnings: it leaves out
 * what it can't make and draws the rest, which looks finished.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'

/**
 * @param {string[]} problems - What OpenSCAD reported (designs.js `reportOf`)
 * @return {?{type: string, title: string, message: string, timeout: number}} The toast, or
 *   null when there is nothing to say
 */
export function problemsToast(problems) {
	if (problems.length === 0) {
		return null
	}
	return {
		type: 'warning',
		title: t('threedviewer', 'Model loaded with warnings'),
		// OpenSCAD's words, with what the design calls things; never read as HTML
		message: n('threedviewer', 'OpenSCAD reported a problem with this design, so part of it may be missing or wrong: {problem}', 'OpenSCAD reported %n problems with this design, so parts of it may be missing or wrong. The first: {problem}', problems.length, { problem: problems[0] }, { escape: false, sanitize: false }),
		timeout: 12000,
	}
}
