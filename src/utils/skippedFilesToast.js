/**
 * The notice for a model that names more files than the viewer fetches for one
 * (MAX_USD_FILES): the rest were not looked for, so they are not called missing.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'

/**
 * @param {string[]} [skippedFiles] - The files the model names that were not looked for
 * @return {?{type: string, title: string, message: string, timeout: number}} The toast, or
 *   null when nothing was skipped
 */
export function skippedFilesToast(skippedFiles) {
	const count = skippedFiles?.length ?? 0
	if (count === 0) {
		return null
	}
	return {
		type: 'warning',
		title: t('threedviewer', 'Model loaded with warnings'),
		// At least: what a layer that was not fetched names in turn is not known
		message: n(
			'threedviewer',
			'The model uses more files than the viewer opens for one model; at least %n was not loaded',
			'The model uses more files than the viewer opens for one model; at least %n were not loaded',
			count,
		),
		timeout: 8000,
	}
}
