/**
 * How many splats this device is asked to draw, and the largest file it opens: the scans'
 * kinds of device (pointclouds/budget.js), with numbers of their own.
 */
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { currentDeviceClass } from '../pointclouds/budget.js'
import { displayCount } from '../utils/displayNumber.js'
import { SPLAT_BUDGET, SPLAT_CEILING } from './limits.js'

/**
 * @param {'desktop'|'tablet'|'phone'} kind - From deviceClass
 * @return {number} Splats to draw at most
 */
export function splatBudgetFor(kind) {
	return SPLAT_BUDGET[kind] ?? SPLAT_BUDGET.desktop
}

/**
 * @return {number} This device's budget
 */
export function splatBudget() {
	return splatBudgetFor(currentDeviceClass())
}

/**
 * @param {'desktop'|'tablet'|'phone'} kind - From deviceClass
 * @return {number} The largest splat it opens, in bytes
 */
export function splatCeilingFor(kind) {
	return SPLAT_CEILING[kind] ?? SPLAT_CEILING.desktop
}

/**
 * @return {number} This device's ceiling
 */
export function splatCeiling() {
	return splatCeilingFor(currentDeviceClass())
}

/**
 * @param {number} kept - Splats drawn
 * @param {number} total - Splats in the file
 * @return {?string} What to tell the person, or null when nothing was left out
 */
export function splatThinningNote(kept, total) {
	if (!(kept < total) || kept <= 0) {
		return null
	}
	const n = Math.round(total / kept)
	return n >= 2
		? t('threedviewer', 'Showing 1 in {n} splats', { n })
		: t('threedviewer', 'Showing {kept} of {total} splats', { kept: displayCount(kept), total: displayCount(total) })
}
