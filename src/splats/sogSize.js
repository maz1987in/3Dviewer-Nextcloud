/**
 * How much memory a .sog takes, from its meta.json alone, before Spark starts on it. SOG
 * keeps a splat's values in WebP pictures, ten to twenty times smaller than they unpack to,
 * so a file well within a device's ceiling can still be more than its browser survives.
 *
 * Only the ends of the zip are read: its list of files, then the one file.
 */
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js'

/** The end of a zip's list of files: 22 bytes, and a comment of up to 64 KB. */
const LIST_END = 0x06054b50
const LIST_END_BYTES = 22
const MAX_COMMENT = 0xffff
const LIST_ENTRY = 0x02014b50
/** Its list and its meta.json are a few KB; nothing larger is read or unpacked. */
const MAX_READ = 1024 ** 2

/**
 * Bytes a splat takes at most while it is unpacked: the row Spark draws it from (16) beside
 * its pixels in five pictures (20). Harmonics add 40 and the pixel saying which (4).
 */
const BYTES_PER_SPLAT = 36
const BYTES_PER_SPLAT_WITH_HARMONICS = 80

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/**
 * @param {Uint8Array} list - A zip's list of files
 * @return {?{method: number, packed: number, size: number, at: number}} Where its meta.json
 *   is and how it is packed, or null when it has none
 */
function findMeta(list) {
	const view = viewOf(list)
	for (let at = 0; at + 46 <= list.length && view.getUint32(at, true) === LIST_ENTRY;) {
		const nameLength = view.getUint16(at + 28, true)
		const name = new TextDecoder().decode(list.subarray(at + 46, at + 46 + nameLength))
		if (name.split('/').pop() === 'meta.json') {
			return { method: view.getUint16(at + 10, true), packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), at: view.getUint32(at + 42, true) }
		}
		at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
	}
	return null
}

/**
 * @param {Blob|Uint8Array} input - The file
 * @return {Promise<?object>} Its meta.json, or null when there is none to be read
 */
async function readMeta(input) {
	const size = input instanceof Blob ? input.size : input.length
	const read = async (start, end) => (input instanceof Blob ? new Uint8Array(await input.slice(start, end).arrayBuffer()) : input.subarray(start, end))

	const tail = await read(Math.max(0, size - LIST_END_BYTES - MAX_COMMENT), size)
	const ends = viewOf(tail)
	let end = tail.length - LIST_END_BYTES
	while (end >= 0 && ends.getUint32(end, true) !== LIST_END) {
		end--
	}
	if (end < 0) {
		return null
	}
	const listSize = ends.getUint32(end + 12, true)
	const listAt = ends.getUint32(end + 16, true)
	const meta = listSize <= MAX_READ ? findMeta(await read(listAt, listAt + listSize)) : null
	if (!meta || meta.packed > MAX_READ || meta.size > MAX_READ) {
		return null
	}
	// The file's own header repeats its name, with extras of another length
	const header = viewOf(await read(meta.at, meta.at + 30))
	const start = meta.at + 30 + header.getUint16(26, true) + header.getUint16(28, true)
	const packed = await read(start, start + meta.packed)
	const bytes = meta.method === 0 ? packed : inflateSync(packed, { out: new Uint8Array(meta.size) })
	return JSON.parse(new TextDecoder().decode(bytes))
}

/**
 * @param {Blob|Uint8Array} input - A .sog file
 * @return {Promise<?number>} The bytes its splats take unpacked, or null when it doesn't
 *   say: Spark says what is wrong with such a file
 */
export async function sogUnpackedSize(input) {
	try {
		const meta = await readMeta(input)
		// Version 1 gives no count, but the shape of its lists
		const count = meta?.count ?? meta?.means?.shape?.[0]
		return Number.isSafeInteger(count) && count >= 0 ? count * (meta.shN ? BYTES_PER_SPLAT_WITH_HARMONICS : BYTES_PER_SPLAT) : null
	} catch {
		return null
	}
}
