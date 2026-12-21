/**
 * Whether the server's own viewer (Nextcloud 36 and later) opens models.
 *
 * It does once the threedviewer-viewer-init script has registered the handler, which runs
 * before the main script. A single-file public share then opens its file in that viewer by
 * itself, so the share page must not mount a second viewer in place.
 */

/** @return {boolean} True when the server's viewer has the model handler */
export function serverViewerOpensModels() {
	return window._nc_viewer_scope?.handlers_v2?.handlers?.has?.('threedviewer') === true
}
