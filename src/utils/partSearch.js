/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * The Parts filter: rows whose name matches, then rows that match by what their file says
 * about them, each in the tree's order. Formats are the caller's: `propertiesOf` hands over
 * a row's properties, made searchable once by `searchable`.
 */

import { SEARCH_LIMIT } from './partsTree.js'

/**
 * @typedef {{name: string, value: string, text: string}} SearchableProperty
 *   A property as the panel shows it, and "name: value" in lower case, each dash a hyphen,
 *   to match against
 */

// Hyphens, dashes and the minus sign, which a reader types as a hyphen whichever is shown
const DASHES = /[\u2010-\u2015\u2212]/g

/**
 * @param {string} text - Text to match, or to match against
 * @return {string} It in lower case, each dash a hyphen
 */
function matchable(text) {
	return text.toLowerCase().replace(DASHES, '-')
}

/**
 * @param {string} name - The property's name
 * @param {string} value - Its value, as shown
 * @return {SearchableProperty} It, ready to be searched
 */
export function searchable(name, value) {
	return { name, value, text: matchable(`${name}: ${value}`) }
}

/**
 * @param {Array<SearchableProperty|SearchableProperty[]>} properties - A row's properties,
 *   some perhaps in lists shared with other rows
 * @param {string} needle - What to look for, in lower case
 * @param {Map<Array, ?SearchableProperty>} seen - What each list looked through in this
 *   search found: an IFC type's list is shared by every element of the type
 * @return {?SearchableProperty} The first that matches
 */
function firstMatch(properties, needle, seen) {
	for (const entry of properties) {
		if (Array.isArray(entry)) {
			if (!seen.has(entry)) {
				seen.set(entry, firstMatch(entry, needle, seen))
			}
			const inner = seen.get(entry)
			if (inner) {
				return inner
			}
		} else if (entry.text.includes(needle)) {
			return entry
		}
	}
	return null
}

/**
 * Rows whose name matches, then rows whose properties do, as a flat list.
 *
 * @param {object} model - The parts tree (`createPartsModel`)
 * @param {string} query - What to look for, in any case
 * @param {(record: object) => ?Array<SearchableProperty|SearchableProperty[]>} propertiesOf
 *   - A row's properties; null or empty for none
 * @param {number} [limit] - How many to stop at, of both kinds
 * @return {{matches: {record: object, property: ?SearchableProperty}[], truncated: boolean}}
 *   `property` is the one that matched, null for a match by name
 */
export function searchParts(model, query, propertiesOf, limit = SEARCH_LIMIT) {
	const needle = matchable(query.trim())
	if (needle === '') {
		return { matches: [], truncated: false }
	}
	const byName = model.search(query, limit)
	const matches = byName.matches.map((record) => ({ record, property: null }))
	if (byName.truncated) {
		return { matches, truncated: true }
	}
	const named = new Set(byName.matches)
	const seen = new Map()
	const stack = [...model.topLevel()].reverse()
	while (stack.length > 0) {
		const record = stack.pop()
		if (!named.has(record)) {
			const properties = propertiesOf(record)
			const property = properties ? firstMatch(properties, needle, seen) : null
			if (property) {
				if (matches.length === limit) {
					return { matches, truncated: true }
				}
				matches.push({ record, property })
			}
		}
		// One at a time: a row can have more children than a call takes arguments
		const children = [...model.childrenOf(record)]
		for (let i = children.length - 1; i >= 0; i--) {
			stack.push(children[i])
		}
	}
	return { matches, truncated: false }
}
