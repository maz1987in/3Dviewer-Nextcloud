/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Has a design drawn: in a worker of its own from the page, or in the calling thread when
 * that is already a worker (the thumbnailer).
 */

import { generateFilePath } from '@nextcloud/router'

// The compiled engine, fonts and libraries, kept for the page's next drawing
let kept = {}

/**
 * @return {?string} Where the app's files are served, which a worker can't ask
 */
function appWebRoot() {
	try {
		return generateFilePath('threedviewer', '', '')
	} catch {
		return null
	}
}

/** @return {DOMException} What a cancelled drawing ends with */
const abortError = () => new DOMException('Aborted', 'AbortError')

/**
 * @param {object} job - What to draw (drawDesign.js), without its assets
 * @param {object} [options] - Options
 * @param {AbortSignal} [options.signal] - Ends it, however far it is
 * @param {boolean} [options.inline] - Draw here rather than in a new worker
 * @return {Promise<object>} What drawDesign gives
 */
export async function runDesign(job, { signal, inline = false } = {}) {
	if (inline) {
		const { drawDesign } = await import('./drawDesign.js')
		return drawDesign(job)
	}
	const { createScadWorker } = await import('./createScadWorker.js')
	if (signal?.aborted) {
		throw abortError()
	}
	const worker = createScadWorker()
	try {
		return await new Promise((resolve, reject) => {
			signal?.addEventListener('abort', () => reject(abortError()), { once: true })
			worker.onmessage = ({ data: { result, error } }) => {
				if (error) {
					reject(Object.assign(new Error(error.message), { kind: error.kind }))
				} else {
					kept = { ...kept, ...result.assets }
					resolve(result)
				}
			}
			worker.onerror = (event) => reject(new Error(event?.message || 'OpenSCAD stopped'))
			worker.postMessage({ job: { ...job, assets: kept }, appWebRoot: appWebRoot() })
		})
	} finally {
		worker.terminate()
	}
}
