/**
 * The handler Nextcloud 36's viewer opens models with.
 *
 * Kept small: it runs on every page, from an init script. The element, and everything
 * the viewer imports, load the first time a model is opened.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { SUPPORTED_MIMES } from './mimes.js'

const MIMES = new Set(SUPPORTED_MIMES)
const TAG_NAME = 'threedviewer-viewer-handler'

export const threedviewerHandler = {
	id: 'threedviewer',
	displayName: t('threedviewer', '3D Viewer'),
	tagName: TAG_NAME,
	group: '3d-models',
	// Each model is a download and a load of its own, not a picture to flip through
	canSlideshow: false,
	enabled: (nodes) => nodes.length > 0 && nodes.every((node) => MIMES.has(node.mime)),
	async onInit() {
		const { defineViewerElement } = await import('./element.js')
		defineViewerElement(TAG_NAME)
	},
}
