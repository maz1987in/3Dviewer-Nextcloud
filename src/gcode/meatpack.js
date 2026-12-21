/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * MeatPack, the encoding binary G-code puts its lines in: the fifteen characters G-code is
 * mostly made of take four bits, two to a byte with the first in the lower half, and 15
 * says that the character follows in a byte of its own.
 */

const SIGNAL = 0xFF // twice, before a command
const ENABLE_PACKING = 251
const DISABLE_PACKING = 250
const RESET = 249
const ENABLE_NO_SPACES = 247
const DISABLE_NO_SPACES = 246

const FULL = 15
const NEWLINE = 10
const CHARACTERS = Uint8Array.from('0123456789. \nGX', (character) => character.charCodeAt(0))
const SPACE_INDEX = 11
const LETTER_E = 69

/**
 * @param {Uint8Array} data - The encoded bytes of one block
 * @return {Uint8Array} The G-code text, as bytes. Spaces left out to save room stay out:
 *   `G1X10Y20E.5` reads the same (toolpath.js).
 */
export function unpackMeat(data) {
	const out = new Uint8Array(data.length * 2)
	let written = 0
	let packed = false
	let noSpaces = false
	let signals = 0
	// Whole characters still to come, and the one that goes after the first of them
	let queue = 0
	let held = 0

	const character = (index) => (index === SPACE_INDEX && noSpaces ? LETTER_E : CHARACTERS[index])

	const receive = (byte) => {
		if (!packed) {
			out[written++] = byte
			return
		}
		if (queue > 0) {
			out[written++] = byte
			if (held > 0) {
				out[written++] = held
				held = 0
			}
			queue--
			return
		}
		const first = byte & 15
		const second = byte >> 4
		if (first === FULL) {
			queue = 1
			if (second === FULL) {
				queue = 2
			} else {
				held = character(second)
			}
			return
		}
		const decoded = character(first)
		out[written++] = decoded
		// A line of an odd length is padded with a second line break, which is not text
		if (decoded === NEWLINE) {
			return
		}
		if (second === FULL) {
			queue = 1
		} else {
			out[written++] = character(second)
		}
	}

	for (const byte of data) {
		if (byte === SIGNAL && signals < 2) {
			signals++
			continue
		}
		if (signals === 2) {
			signals = 0
			if (byte === ENABLE_PACKING) {
				packed = true
			} else if (byte === DISABLE_PACKING || byte === RESET) {
				packed = false
			} else if (byte === ENABLE_NO_SPACES) {
				noSpaces = true
			} else if (byte === DISABLE_NO_SPACES) {
				noSpaces = false
			}
			continue
		}
		if (signals === 1) {
			signals = 0
			receive(SIGNAL)
		}
		receive(byte)
	}
	return out.subarray(0, written)
}
