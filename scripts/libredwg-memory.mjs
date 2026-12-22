/**
 * Build-time rewrite of LibreDWG's WebAssembly (DWG drawings, src/drawings/libredwg.js) so
 * that it starts with 16 MB of memory, not 1 GB.
 *
 * `@mlightcad/libredwg-web` is built with an initial memory of 1 GB (16384 pages) that can
 * grow to 4 GB. A browser has to reserve the initial memory before the module reads a byte,
 * and one that can't, such as a phone short of memory or a 32-bit browser, fails to start
 * it, so even a small drawing would be called too large. What the module needs to start is
 * its data and stack, which end below 7.4 MB; the heap after them grows as a file needs it
 * (the glue's `emscripten_resize_heap`). Only the memory section's minimum changes, written
 * in as many bytes as before, so nothing else in the file moves.
 */

const PAGE = 65536

/**
 * The sections of a WebAssembly module, and the readers for the parts used here.
 *
 * @param {Uint8Array} bytes - The module
 * @return {{sections: Array<{id: number, start: number, end: number}>, reader: function(number): object}}
 */
function parse(bytes) {
	if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d || bytes[4] !== 1) {
		throw new Error('libredwg-memory: not a WebAssembly module of version 1')
	}
	const reader = (at) => ({
		at,
		u32() {
			let result = 0
			let shift = 0
			let byte
			do {
				if (this.at >= bytes.length) {
					throw new Error('libredwg-memory: the module ends inside a number')
				}
				byte = bytes[this.at++]
				result += (byte & 0x7f) * 2 ** shift
				shift += 7
			} while (byte & 0x80)
			return result
		},
		i32() {
			let result = 0
			let shift = 0
			let byte
			do {
				byte = bytes[this.at++]
				result |= (byte & 0x7f) << shift
				shift += 7
			} while (byte & 0x80)
			return shift < 32 && (byte & 0x40) ? result | (~0 << shift) : result
		},
	})
	const sections = []
	const r = reader(8)
	while (r.at < bytes.length) {
		const id = bytes[r.at++]
		const size = r.u32()
		sections.push({ id, start: r.at, end: r.at + size })
		r.at += size
	}
	if (r.at !== bytes.length) {
		throw new Error('libredwg-memory: a section runs past the end of the module')
	}
	return { sections, reader }
}

/**
 * The module's one memory: its limits in pages, and where the minimum is written.
 *
 * @param {Uint8Array} bytes - The module
 * @return {{initial: number, maximum: ?number, at: number, length: number, needed: number}}
 *   `needed` is the bytes its data and its stack's start take
 */
function memorySection(bytes) {
	const { sections, reader } = parse(bytes)
	const memory = sections.filter(({ id }) => id === 5)
	if (memory.length !== 1) {
		throw new Error('libredwg-memory: the module defines no memory of its own')
	}
	const r = reader(memory[0].start)
	if (r.u32() !== 1) {
		throw new Error('libredwg-memory: the module defines more than one memory')
	}
	const flags = r.u32()
	if (flags & ~1) {
		throw new Error(`libredwg-memory: the memory is shared or 64-bit (flags ${flags})`)
	}
	const at = r.at
	const initial = r.u32()
	const length = r.at - at
	const maximum = flags & 1 ? r.u32() : null

	// The stack pointer is the first global, a mutable i32 set to where the stack starts; it
	// grows down from there, towards the data
	let needed = 0
	const globals = sections.find(({ id }) => id === 6)
	if (globals) {
		const g = reader(globals.start)
		if (g.u32() > 0 && bytes[g.at] === 0x7f && bytes[g.at + 1] === 1 && bytes[g.at + 2] === 0x41) {
			g.at += 3
			needed = Math.max(needed, g.i32())
		}
	}
	const data = sections.find(({ id }) => id === 11)
	if (data) {
		const d = reader(data.start)
		for (let n = d.u32(); n > 0; n--) {
			const kind = d.u32()
			let offset = 0
			if (kind === 0 || kind === 2) {
				if (kind === 2) {
					d.u32()
				}
				if (bytes[d.at++] !== 0x41) {
					throw new Error('libredwg-memory: a data segment is placed by a global')
				}
				offset = d.i32()
				if (bytes[d.at++] !== 0x0b) {
					throw new Error('libredwg-memory: a data segment\'s offset is no constant')
				}
			}
			const size = d.u32()
			d.at += size
			if (kind !== 1) {
				needed = Math.max(needed, offset + size)
			}
		}
	}
	if (needed === 0) {
		throw new Error('libredwg-memory: found neither the stack nor the data, so can\'t tell what the module needs')
	}
	return { initial, maximum, at, length, needed }
}

/**
 * @param {Uint8Array} bytes - A WebAssembly module
 * @return {{initial: number, maximum: ?number}} Its memory's limits, in 64 KB pages
 */
export function memoryOf(bytes) {
	const { initial, maximum } = memorySection(bytes)
	return { initial, maximum }
}

/**
 * @param {Uint8Array} bytes - `@mlightcad/libredwg-web/wasm/libredwg-web.wasm`
 * @param {number} [pages] - The memory to start with, in 64 KB pages
 * @return {Uint8Array} A copy that starts with that memory, the same length
 * @throws {Error} When that is less than the module's data and stack, or the module isn't
 *   laid out as this expects
 */
export function lowerInitialMemory(bytes, pages = 256) {
	const { initial, at, length, needed } = memorySection(bytes)
	if (pages * PAGE < needed) {
		throw new Error(`libredwg-memory: ${pages} pages is less than the ${needed} bytes the module's data and stack take`)
	}
	if (pages >= initial) {
		throw new Error(`libredwg-memory: the module already starts with ${initial} pages`)
	}
	// LEB128 in the same number of bytes: each but the last carries a continuation bit,
	// which a number padded this way is allowed (the format permits up to 5 bytes)
	if (pages >= 2 ** (7 * length)) {
		throw new Error(`libredwg-memory: ${pages} doesn't fit the ${length} bytes the minimum takes`)
	}
	const out = Uint8Array.from(bytes)
	for (let i = 0, rest = pages; i < length; i++, rest = Math.floor(rest / 128)) {
		out[at + i] = (rest % 128) | (i < length - 1 ? 0x80 : 0)
	}
	return out
}
