/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The sizes typed in Compare's Changes key, kept per pair compared in this browser: the
 * smallest change coloured and, for a scan against a mesh, how far a point may be from the
 * mesh before it is left out. A pair is the open file and the file compared with it, or the
 * open file and any of its earlier versions: last week's check and this week's compare other
 * versions, and the sizes are the file's. Kept in localStorage as a list of [key, sizes], the pair used longest ago first, so
 * the oldest is the one forgotten past MAX_CHANGES_PAIRS. Storage that is full, blocked or
 * unreadable is as if nothing were kept; nothing here throws.
 */

import { alignmentKey } from './comparedPair.js'

const STORAGE_KEY = 'threedviewer:changes-sizes'

/** The most pairs kept */
export const MAX_CHANGES_PAIRS = 100

const NONE = Object.freeze({ toleranceMm: null, farMm: null })

/**
 * What the open model is compared with, as its sizes are kept: another file by its id, as a
 * saved fit names it; any earlier version of the open file as one.
 *
 * @param {object} compared - The comparison
 * @param {?string} compared.source - Compare's comparisonSource: 'file' or 'version'
 * @param {?(number|string)} [compared.fileId] - The other file's id
 * @param {?string} [compared.versionId] - The version's id
 * @return {?string} `file-<id>` or `version`; null for a model with no Nextcloud file
 */
export function changesPairName({ source, fileId = null, versionId = null }) {
	const named = alignmentKey({ source, fileId, versionId })
	return named && source === 'version' ? 'version' : named
}

/**
 * @param {?(number|string)} openFileId - The open model's file id
 * @param {?string} pair - What it is compared with, from changesPairName
 * @return {?string} The pair's key, or null without a saved file or a pair
 */
export function changesSizesKey(openFileId, pair) {
	return pair && /^[1-9][0-9]{0,17}$/.test(String(openFileId ?? '')) ? `${openFileId}|${pair}` : null
}

/**
 * @param {unknown} value - A stored size
 * @return {?number} It, if a positive, finite length; else null
 */
const length = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null)

/** @return {?Storage} This browser's localStorage, or null where it cannot be reached */
function defaultStorage() {
	try {
		return globalThis.localStorage ?? null
	} catch {
		return null
	}
}

/**
 * @param {?Storage} storage - Where the pairs are kept
 * @return {Array<[string, object]>} The pairs kept, oldest first; none when unreadable
 */
function readAll(storage) {
	try {
		const list = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]')
		return Array.isArray(list) ? list.filter((entry) => Array.isArray(entry) && typeof entry[0] === 'string') : []
	} catch {
		return []
	}
}

/**
 * The sizes kept for a pair.
 *
 * @param {?string} key - From changesSizesKey
 * @param {?Storage} [storage] - Where they are kept; localStorage by default
 * @return {{toleranceMm: ?number, farMm: ?number}} In millimetres; null for one not kept
 */
export function readChangesSizes(key, storage = defaultStorage()) {
	if (!key) {
		return { ...NONE }
	}
	const sizes = readAll(storage).find(([each]) => each === key)?.[1]
	return { toleranceMm: length(sizes?.toleranceMm), farMm: length(sizes?.farMm) }
}

/**
 * Keep a pair's sizes, as the newest; both none forgets the pair.
 *
 * @param {?string} key - From changesSizesKey; none keeps nothing
 * @param {{toleranceMm: ?number, farMm: ?number}} sizes - In millimetres
 * @param {?Storage} [storage] - Where they are kept; localStorage by default
 */
export function writeChangesSizes(key, { toleranceMm, farMm }, storage = defaultStorage()) {
	if (!key || !storage) {
		return
	}
	const kept = { toleranceMm: length(toleranceMm), farMm: length(farMm) }
	const list = readAll(storage).filter(([each]) => each !== key)
	if (kept.toleranceMm !== null || kept.farMm !== null) {
		list.push([key, kept])
	}
	try {
		storage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX_CHANGES_PAIRS)))
	} catch {
		// Full or blocked: the sizes still apply to the comparison in view
	}
}
