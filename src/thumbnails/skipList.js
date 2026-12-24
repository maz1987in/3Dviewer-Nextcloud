/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The file versions this browser gave up making a thumbnail for, so background work does
 * not retry them on every folder visit. Keyed by file id and etag, so a changed file is
 * tried again. A skip for a companion that was not there lapses by itself: the companion
 * may only have been uploading. Kept in localStorage, which can be missing or throw (private windows,
 * blocked site data), so every access is guarded and failure means "nothing is skipped".
 */

const STORAGE_KEY = 'threedviewer:thumbnailSkips'
const MAX_ENTRIES = 2000
const MINUTE_MS = 60 * 1000
// How long a temporary skip lasts, the first time and from then on. An upload is over in
// minutes; a companion missing after that is most likely gone, and looking for it downloads
// the model each time
const TEMPORARY_MS = [10 * MINUTE_MS, 24 * 60 * MINUTE_MS]

/**
 * @param {number} fileId - Nextcloud file id
 * @param {string} etag - Version of the file
 * @return {string} Entry key
 */
function entryKey(fileId, etag) {
	return `${fileId}:${etag}`
}

/**
 * When a file was skipped (epoch ms), or for a temporary skip also when it lapses and how
 * many times the file was skipped so.
 *
 * @typedef {number|{at: number, until: number, tries: number}} Skip
 */

/**
 * @param {Skip} skip - An entry
 * @return {number} When it was made
 */
function madeAt(skip) {
	return typeof skip === 'number' ? skip : (skip?.at ?? 0)
}

/**
 * @return {Object<string, Skip>} Entry key to its skip
 */
function readSkips() {
	try {
		const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY))
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
	} catch (e) {
		return {}
	}
}

/**
 * Whether this version of the file was skipped before, by a skip that has not lapsed.
 *
 * @param {number} fileId - Nextcloud file id
 * @param {string} etag - Version of the file
 * @return {boolean} True when it is on the skip list
 */
export function isSkipped(fileId, etag) {
	const skips = readSkips()
	const key = entryKey(fileId, etag)
	return Object.hasOwn(skips, key) && !(skips[key]?.until <= Date.now())
}

/**
 * Put this version of the file on the skip list, dropping the oldest entries past the cap.
 *
 * @param {number} fileId - Nextcloud file id
 * @param {string} etag - Version of the file
 * @param {object} [options] - What kind of skip
 * @param {boolean} [options.temporary] - Lapse after a while, for a reason that may pass
 */
export function markSkipped(fileId, etag, { temporary = false } = {}) {
	try {
		const skips = readSkips()
		const key = entryKey(fileId, etag)
		const at = Date.now()
		if (temporary) {
			// A lapsed one is still there and says it is not the first time
			const tries = skips[key]?.tries ?? 0
			skips[key] = { at, until: at + TEMPORARY_MS[Math.min(tries, TEMPORARY_MS.length - 1)], tries: tries + 1 }
		} else {
			skips[key] = at
		}
		const keep = Object.entries(skips)
			.sort((a, b) => madeAt(a[1]) - madeAt(b[1]))
			.slice(-MAX_ENTRIES)
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(keep)))
	} catch (e) {
		// Storage unavailable: the file is simply tried again next time
	}
}

/**
 * Take this version of the file off the skip list, as if it was never on it.
 *
 * @param {number} fileId - Nextcloud file id
 * @param {string} etag - Version of the file
 */
export function unmarkSkipped(fileId, etag) {
	try {
		const skips = readSkips()
		delete skips[entryKey(fileId, etag)]
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(skips))
	} catch (e) {
		// Storage unavailable: nothing was kept
	}
}

/**
 * Empty the skip list so every file is tried again.
 */
export function clearSkips() {
	try {
		window.localStorage.removeItem(STORAGE_KEY)
	} catch (e) {
		// Storage unavailable: nothing was kept
	}
}
