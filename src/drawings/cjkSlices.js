/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which slice of fonts-cjk/ holds a character: the fonts DXF text falls back to for
 * Chinese, Japanese and Korean, Noto Sans SC and the Hangul of Noto Sans KR, cut as Google
 * Fonts serves them (scripts/update-cjk-fonts.mjs). Imported only for a drawing whose text
 * has characters DejaVu lacks, so its data is a chunk of its own.
 */

import { NAMES, RANGES } from './cjkSlices.data.js'

let table = null

/**
 * @return {{starts: Uint32Array, ends: Uint32Array, slices: Uint16Array, points: number[][]}}
 *   The ranges of every slice, sorted by their first code point, and each slice's code points
 */
function read() {
	if (table) {
		return table
	}
	const ranges = []
	const points = RANGES.split('|').map((list, slice) => {
		const own = []
		let last = 0
		for (const item of list.split(' ').filter(Boolean)) {
			const [distance, length = '0'] = item.split('-')
			const first = last + parseInt(distance, 16)
			last = first + parseInt(length, 16)
			ranges.push([first, last, slice])
			for (let point = first; point <= last; point++) {
				own.push(point)
			}
		}
		return own
	})
	ranges.sort(([a], [b]) => a - b)
	table = {
		starts: Uint32Array.from(ranges, ([first]) => first),
		ends: Uint32Array.from(ranges, ([, last]) => last),
		slices: Uint16Array.from(ranges, ([, , slice]) => slice),
		points,
	}
	return table
}

/**
 * @param {number} point - A code point
 * @return {number} The index in NAMES of the slice holding it, or -1
 */
function sliceOf(point) {
	const { starts, ends, slices } = read()
	let low = 0
	let high = starts.length - 1
	while (low <= high) {
		const middle = (low + high) >> 1
		if (point < starts[middle]) {
			high = middle - 1
		} else if (point > ends[middle]) {
			low = middle + 1
		} else {
			return slices[middle]
		}
	}
	return -1
}

/**
 * @param {Iterable<string>} chars - Characters, one code point each
 * @return {string[]} The slices holding them, each once, in the order a character is looked
 *   for in them (Chinese before Korean); characters no slice holds are left out
 */
export function slicesFor(chars) {
	const found = new Set()
	for (const char of chars) {
		const slice = sliceOf(char.codePointAt(0))
		if (slice >= 0) {
			found.add(slice)
		}
	}
	return [...found].sort((a, b) => a - b).map((slice) => NAMES[slice])
}

/**
 * @param {string} name - A slice, such as `sc-12`
 * @return {number[]} The code points the map gives it
 */
export function sliceCodePoints(name) {
	return read().points[NAMES.indexOf(name)] ?? []
}
