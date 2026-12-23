/**
 * The notice for a model that opened without some of what its file holds: parts that are in
 * other files, which the viewer does not open.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'

/**
 * @param {{inOtherFiles?: number}} [leftOut] - What its loader could not draw: how many
 *   parts are in other files
 * @return {?{type: string, title: string, message: string, timeout: number}} The toast, or
 *   null when nothing was left out
 */
export function leftOutToast(leftOut) {
	if (!leftOut?.inOtherFiles) {
		return null
	}
	return {
		type: 'warning',
		title: t('threedviewer', 'Model loaded with warnings'),
		message: n('threedviewer', '%n part is in another file and is not shown', '%n parts are in other files and are not shown', leftOut.inOtherFiles),
		timeout: 8000,
	}
}
