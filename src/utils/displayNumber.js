/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Numbers and dates as the reader writes them, by the region set in Nextcloud: 0,800 mm in
 * German where English has 0.800 mm. For what is shown only. A number that is read again (a
 * field's value, a view link, a file) keeps its point.
 *
 * Numbers take the region's separators and always the digits 0-9: Arabic-Indic digits joined by
 * a comma or "×" are one right-to-left run, so a point would read (z, y, x) and a size height
 * first on a page that runs left to right.
 */
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCanonicalLocale } from '@nextcloud/l10n'
import { formatLength } from './sourceUnits.js'

/**
 * @return {string|undefined} The reader's locale, or undefined, the browser's own, when
 *   Nextcloud's is not one the browser can read
 */
export function readerLocale() {
	try {
		return Intl.getCanonicalLocales(getCanonicalLocale())[0]
	} catch {
		return undefined
	}
}

// Kept: the performance panel writes its numbers again every frame
const formats = new Map()

/**
 * @param {object} options - Intl.NumberFormat's: the decimals, and whether thousands are set apart
 * @return {Intl.NumberFormat} The format for the reader's locale
 */
function numberFormat(options) {
	const locale = readerLocale()
	const key = `${locale} ${options.minimumFractionDigits} ${options.maximumFractionDigits} ${options.useGrouping}`
	if (!formats.has(key)) {
		formats.set(key, new Intl.NumberFormat(locale, { ...options, numberingSystem: 'latn' }))
	}
	return formats.get(key)
}

/**
 * A number the code has written, with the decimals it was given: "0.0500", "1.20e+6". No
 * thousands separator, as it has none.
 *
 * @param {number|string} written - The number, with a point
 * @return {string} The same digits with the reader's separator; anything else as it is
 */
export function displayNumber(written) {
	const [, number, decimals = '', exponent = ''] = /^(-?\d+(?:\.(\d+))?)(e[+-]\d+)?$/.exec(String(written)) ?? []
	if (number === undefined) {
		return String(written)
	}
	const digits = { minimumFractionDigits: decimals.length, maximumFractionDigits: decimals.length, useGrouping: false }
	return numberFormat(digits).format(Number(number)) + exponent
}

/**
 * @param {number} value - A length, in its display unit
 * @param {number} [minDecimals] - Decimals for a length of 0.1 and over
 * @return {string} It as formatLength writes it, for the reader
 */
export function displayLength(value, minDecimals) {
	return displayNumber(formatLength(value, minDecimals))
}

/**
 * @param {number} value - A length, in its display unit
 * @return {string} It with two decimals, or one and an exponent below 0.01, for the reader
 */
export function displayShortLength(value) {
	return displayNumber(value !== 0 && value < 0.01 ? value.toExponential(1) : value.toFixed(2))
}

/**
 * @param {number} value - A count, or a value large enough to need its thousands apart
 * @param {number} [decimals] - At most this many decimals
 * @return {string} It with the reader's thousands separator: 1,204
 */
export function displayCount(value, decimals = 0) {
	return numberFormat({ minimumFractionDigits: 0, maximumFractionDigits: decimals, useGrouping: true }).format(value)
}

/**
 * @param {{x: number, y: number, z: number}} point - A place in the scene
 * @return {string} Its coordinates, set apart by ";" where a comma is the decimal separator
 */
export function displayPoint({ x, y, z }) {
	const written = [x, y, z].map((n) => displayNumber(n.toFixed(2)))
	return `(${written.join(displayNumber('0.0').includes(',') ? '; ' : ', ')})`
}

/**
 * @param {number} milliseconds - Since the epoch
 * @param {object} [options] - Intl.DateTimeFormat's
 * @return {string} The date; with the options, what they ask for
 */
export function displayDate(milliseconds, options) {
	return new Intl.DateTimeFormat(readerLocale(), options).format(new Date(milliseconds))
}
