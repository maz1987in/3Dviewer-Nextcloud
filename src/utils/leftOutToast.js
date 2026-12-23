/**
 * The notice for a model that opened without some of what its file holds: parts that are in
 * other files, which the viewer does not open, or objects saved without the triangles to
 * draw them with.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t, translatePlural as n } from '@nextcloud/l10n'

/**
 * @param {{inOtherFiles?: number, withoutDisplayMesh?: number}} leftOut - What was left out
 * @return {?string} How to say it
 */
function messageFor({ inOtherFiles, withoutDisplayMesh }) {
	if (inOtherFiles) {
		return n('threedviewer', '%n part is in another file and is not shown', '%n parts are in other files and are not shown', inOtherFiles)
	}
	if (withoutDisplayMesh) {
		return n('threedviewer', '%n object has no display mesh and is not shown. Open the file in Rhino in a shaded view and save it without “Save small” to include it.', '%n objects have no display mesh and are not shown. Open the file in Rhino in a shaded view and save it without “Save small” to include them.', withoutDisplayMesh)
	}
	return null
}

/**
 * @param {{inOtherFiles?: number, withoutDisplayMesh?: number}} [leftOut] - What its loader
 *   could not draw: how many parts are in other files (FreeCAD), and how many objects have
 *   no display mesh (Rhino)
 * @return {?{type: string, title: string, message: string, timeout: number}} The toast, or
 *   null when nothing was left out
 */
export function leftOutToast(leftOut) {
	const message = messageFor(leftOut ?? {})
	return message && {
		type: 'warning',
		title: t('threedviewer', 'Model loaded with warnings'),
		message,
		timeout: 8000,
	}
}
