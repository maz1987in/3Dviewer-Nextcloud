/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Draws one OpenSCAD design off the main thread (drawDesign.js). A design may run without
 * end, so whoever started it ends it: cancelling a load, or changing a setting again,
 * terminates this worker.
 *
 * In: `{ job, appWebRoot }`, the last where the app's files are served. Out:
 * `{ result }` or `{ error: { kind, message } }`.
 */

import { setAppWebRoot } from '../loaders/appAssetPath.js'
import { drawDesign } from './drawDesign.js'

self.onmessage = async ({ data: { job, appWebRoot } }) => {
	try {
		if (appWebRoot) {
			setAppWebRoot(appWebRoot)
		}
		self.postMessage({ result: await drawDesign(job) })
	} catch (error) {
		self.postMessage({ error: { kind: error?.kind ?? 'other', message: String(error?.message ?? error) } })
	}
}
