/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Starts the worker that finds edges. Kept in a file of its own, as createPointCloudWorker
 * is, because Jest can't parse `import.meta`; tests mock this module.
 *
 * @return {Worker} A fresh worker; the caller owns it and must terminate it
 */
export function createEdgesWorker() {
	return new Worker(new URL('./edges.worker.js', import.meta.url), { type: 'module' })
}
