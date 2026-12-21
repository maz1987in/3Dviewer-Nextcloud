/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * When the tools panel offers an export of only the parts showing, or only the parts chosen. Kept apart from
 * shownForExport.js, which loads only for such an export, so the panel carries no more.
 */

/**
 * Whether the tools panel offers to export only the parts showing: while the Parts panel
 * hides or isolates something, for any format but a ZIP (the source files, always all
 * of them).
 *
 * @param {?{hidden: number, isolated: boolean}} summary - The Parts panel's summary, or
 *   nothing before the panel is loaded
 * @param {string} format - The export format chosen
 * @return {boolean}
 */
export function offersShownOnly(summary, format) {
	return Boolean(summary && (summary.hidden > 0 || summary.isolated) && format !== 'zip')
}

/**
 * Whether the tools panel offers to export only the parts chosen: while the Parts panel has
 * one or more chosen, for any format but a ZIP.
 *
 * @param {?{count: number}} chosen - The Parts panel's parts chosen, or nothing before the
 *   panel is loaded
 * @param {string} format - The export format chosen
 * @return {boolean}
 */
export function offersChosenOnly(chosen, format) {
	return Boolean(chosen && chosen.count > 0 && format !== 'zip')
}

/**
 * Whether Export offers to write each chosen part to a file of its own: while only the
 * parts chosen are written, two or more of them, for any format but a ZIP.
 *
 * @param {?{count: number}} chosen - Parts' choice
 * @param {string} format - The export format
 * @param {boolean} chosenOnly - Whether only the parts chosen are written
 * @return {boolean} Whether to offer it
 */
export function offersEachFile(chosen, format, chosenOnly) {
	return Boolean(chosenOnly && chosen && chosen.count >= 2 && format !== 'zip')
}
