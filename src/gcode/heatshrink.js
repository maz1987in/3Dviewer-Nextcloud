/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Heatshrink, the LZSS compression binary G-code uses for its moves: bits from the highest
 * down, where 1 is followed by a byte as it is, and 0 by how far back to copy from and how
 * much, each less one.
 */

/**
 * @param {Uint8Array} data - The compressed bytes
 * @param {number} windowBits - Bits of the distance to copy from
 * @param {number} lookaheadBits - Bits of the length to copy
 * @param {number} size - The size uncompressed, as the file gives it
 * @return {Uint8Array} The bytes; fewer than `size` when the data ends early
 */
export function unshrink(data, windowBits, lookaheadBits, size) {
	// No more can come out than this, whatever size a damaged file claims
	const most = Math.ceil(data.length * 8 * (1 << lookaheadBits) / (1 + windowBits + lookaheadBits))
	const out = new Uint8Array(Math.min(size, Math.max(most, data.length)))
	const bits = data.length * 8
	let at = 0 // in bits
	let written = 0

	const take = (count) => {
		let value = 0
		for (let left = count; left > 0;) {
			const offset = at & 7
			const some = Math.min(8 - offset, left)
			value = (value << some) | ((data[at >> 3] >> (8 - offset - some)) & ((1 << some) - 1))
			at += some
			left -= some
		}
		return value
	}

	while (written < out.length && at < bits) {
		if (take(1) === 1) {
			if (at + 8 > bits) {
				break
			}
			out[written++] = take(8)
			continue
		}
		if (at + windowBits + lookaheadBits > bits) {
			break
		}
		const distance = take(windowBits) + 1
		const length = take(lookaheadBits) + 1
		for (let n = 0; n < length && written < out.length; n++, written++) {
			// The window starts out as zeros
			out[written] = written >= distance ? out[written - distance] : 0
		}
	}
	return written === out.length ? out : out.subarray(0, written)
}
