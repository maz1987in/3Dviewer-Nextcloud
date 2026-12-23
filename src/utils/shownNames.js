/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What the app's own tables call their entries, in the reader's language. The tables
 * (config/lightingPresets.js, the units in config/viewer-config.js) are plain data without
 * imports, so the names are written here.
 */
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCanonicalLocale, translate as t } from '@nextcloud/l10n'

/**
 * @param {string} key - A key of LIGHTING_PRESETS
 * @return {string} The preset's name
 */
export function lightingPresetName(key) {
	return {
		default: t('threedviewer', 'Default'),
		studio: t('threedviewer', 'Studio'),
		outdoor: t('threedviewer', 'Outdoor'),
		dramatic: t('threedviewer', 'Dramatic'),
		flat: t('threedviewer', 'Flat'),
	}[key] ?? key
}

/**
 * @param {string} key - A key of VIEWER_CONFIG.measurement.unitScales
 * @return {string} The unit's name
 */
export function unitName(key) {
	return {
		millimeters: t('threedviewer', 'Millimetres'),
		centimeters: t('threedviewer', 'Centimetres'),
		meters: t('threedviewer', 'Metres'),
		inches: t('threedviewer', 'Inches'),
		feet: t('threedviewer', 'Feet'),
		units: t('threedviewer', 'Generic Units'),
	}[key] ?? key
}

/**
 * What follows a length in a unit: its symbol, the same in every language, or the word for
 * a file's own numbers.
 *
 * @param {{ suffix: string, fileUnits?: boolean }} unit - An entry of
 *   VIEWER_CONFIG.measurement.unitScales
 * @return {string} For example "mm"
 */
export function unitText(unit) {
	return unit.fileUnits ? t('threedviewer', 'units') : unit.suffix
}

/**
 * A month as the file browser's index names it, "December 2026" whatever the language, for
 * the reader. The files are grouped by the Gregorian calendar, which not every locale's
 * dates use.
 *
 * @param {string} name - The month's name in the index
 * @return {string} For example "Dezember 2026"
 */
export function monthTitle(name) {
	const first = new Date(`1 ${name}`)
	if (Number.isNaN(first.getTime())) {
		return name
	}
	return new Intl.DateTimeFormat(getCanonicalLocale(), { month: 'long', year: 'numeric', calendar: 'gregory' }).format(first)
}
