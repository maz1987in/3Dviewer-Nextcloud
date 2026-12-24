/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A comparison in a view link (utils/viewLink.js `v`): what the viewer is compared with, as a
 * link can name it, where a compared file is in the reader's own files, and the order a
 * link's comparison is put back in. The viewer supplies each step, so the order is the same
 * whatever the steps do.
 */

/**
 * @typedef {import('./viewLink.js').LinkedComparison} LinkedComparison
 */

/**
 * What the viewer is compared with, as a link names it.
 *
 * @param {object} state - Compare's state
 * @param {?string} state.source - 'version', 'file' or another kind (a model from the computer)
 * @param {?(number|string)} state.fileId - The other file's id
 * @param {?{id: string}} state.version - The earlier version
 * @param {boolean} state.hasModel - Whether the compared model is loaded
 * @param {boolean} state.overlay - Whether it is over the open model
 * @param {boolean} state.changesShown - Whether Changes is shown or measuring
 * @param {?number} state.toleranceMm - The smallest change chosen, or null
 * @param {?number} state.farMm - The far size chosen, or null
 * @return {?LinkedComparison} Null with nothing a link could name
 */
export function linkedComparison({ source, fileId, version, hasModel, overlay, changesShown, toleranceMm, farMm }) {
	if (!hasModel) {
		return null
	}
	let id = null
	if (source === 'version' && /^[0-9]{1,20}$/.test(String(version?.id ?? ''))) {
		id = String(version.id)
	} else if (source === 'file' && /^[1-9][0-9]{0,15}$/.test(String(fileId ?? ''))) {
		id = Number(fileId)
	}
	if (id === null) {
		return null
	}
	const changes = Boolean(changesShown)
	return {
		source,
		id,
		overlay: Boolean(overlay),
		changes,
		toleranceMm: changes ? (toleranceMm ?? null) : null,
		farMm: changes ? (farMm ?? null) : null,
	}
}

/**
 * Where a compared file is in the reader's files, from the status the server gives for it.
 *
 * @param {?{name: string, dir: string}} status - From thumbnails/thumbnailApi `fetchStatus`
 * @return {?string} `/folder/name`, or `/name` at the top; null without a name
 */
export function comparedPath(status) {
	if (!status?.name) {
		return null
	}
	const dir = String(status.dir ?? '').replace(/\/+$/, '')
	return dir === '' || dir === '.' ? `/${status.name}` : `${dir}/${status.name}`
}

/**
 * Put a link's comparison back: load and place it, with the link's camera, wait for the fit saved
 * for the pair, then Overlay as the link says and the camera again, since loading, a saved fit
 * and Overlay fit it to the models, and the sizes and Changes last: they move no camera. The
 * wait and the measuring may take long enough for the reader to turn the model. A comparison that cannot be opened is said, and
 * the camera is still put back; one stopped meanwhile (another model) does nothing more.
 *
 * @param {LinkedComparison} linked - From the link
 * @param {object} steps - The viewer's
 * @param {function(LinkedComparison): Promise<void>} steps.load - Find, load and place it
 * @param {function(): Promise<void>} steps.savedFit - Settled once the saved fit was asked for
 * @param {function(): void} steps.overlay - Lay it over the open model
 * @param {function(): boolean} steps.overlayOffered - Whether Overlay is offered for the pair: another
 *   file only once aligned, as its button is
 * @param {function({toleranceMm: ?number, farMm: ?number}): void} steps.setSizes - Changes' sizes
 * @param {function(): boolean} steps.changesOffered - Whether Changes is offered for the pair
 * @param {function(): Promise<void>} steps.showChanges - Measure and colour what changed
 * @param {function(): (void|Promise<void>)} steps.camera - Put the link's camera back, in place of
 *   the fits that the loads, Overlay and a saved fit asked for, unless the reader has moved it
 *   since it was last put
 * @param {function(Error): void} steps.fail - Say it could not be opened
 * @return {Promise<boolean>} Whether the comparison was opened
 */
export async function applyLinkedComparison(linked, steps) {
	try {
		await steps.load(linked)
	} catch (error) {
		if (error?.name === 'AbortError') {
			return false
		}
		steps.fail(error)
		await steps.camera()
		return false
	}
	await steps.camera()
	// A fit that cannot be asked for leaves the pair as Compare placed it
	await steps.savedFit().catch(() => {})
	if (linked.overlay && steps.overlayOffered()) {
		steps.overlay()
	}
	await steps.camera()
	if (linked.changes && steps.changesOffered()) {
		steps.setSizes({ toleranceMm: linked.toleranceMm, farMm: linked.farMm })
		await steps.showChanges()
	}
	return true
}
