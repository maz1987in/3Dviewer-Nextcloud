/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * @param {?AbortSignal} signal - A load's
 * @throws {DOMException} An AbortError, once the load is cancelled
 */
export function throwIfAborted(signal) {
	if (signal?.aborted) {
		throw new DOMException('Aborted', 'AbortError')
	}
}

/**
 * A download, read as it arrives. Held once: into a buffer of the length the server gave,
 * which grows when more comes, as it does when the length is of a compressed download.
 *
 * @param {Response} response - The answer to a fetch
 * @param {object} [options] - How to read it
 * @param {function(number, number): void} [options.onBytes] - Told the bytes received so far,
 *   and how many there are in all, 0 when the server did not say
 * @param {AbortSignal} [options.signal] - The fetch's: a body cut short by it is a cancellation
 * @return {Promise<ArrayBuffer>} The bytes
 */
export async function readBody(response, { onBytes = () => {}, signal } = {}) {
	const reader = response.body?.getReader?.()
	if (!reader) {
		return response.arrayBuffer()
	}
	const total = parseInt(response.headers.get('content-length') || '0', 10)
	let bytes = new Uint8Array(total)
	let received = 0
	try {
		for (;;) {
			const { done, value } = await reader.read()
			if (done) {
				break
			}
			if (received + value.length > bytes.length) {
				const grown = new Uint8Array(Math.max(bytes.length * 2, received + value.length))
				grown.set(bytes.subarray(0, received))
				bytes = grown
			}
			bytes.set(value, received)
			received += value.length
			onBytes(received, total)
		}
	} catch (error) {
		// Some browsers fail a body cut short by an abort with a network error instead
		throwIfAborted(signal)
		throw error
	}
	return received === bytes.length ? bytes.buffer : bytes.buffer.slice(0, received)
}
