/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DXF file's bytes as the text the parser reads: lines in pairs, a group code and its
 * value. Two things stand between them. The text is in UTF-8 since AutoCAD 2007 and in the
 * writer's own code page before that, which the header names; and a DXF can be written in
 * binary, the same pairs with the numbers packed.
 *
 * Plain module, no three.js and no DOM: it runs in the thumbnail worker.
 */

const BINARY_SENTINEL = 'AutoCAD Binary DXF\r\n\x1a\0'

/** Encodings of `$DWGCODEPAGE` whose name is not `windows-` and the number. */
const CODE_PAGES = Object.freeze({
	932: 'shift_jis',
	936: 'gbk',
	949: 'euc-kr',
	950: 'big5',
	866: 'ibm866',
})

/** How far into the file the header naming the code page is looked for, in bytes. */
const HEADER_BYTES = 65536

/**
 * @param {Uint8Array} bytes - Some bytes
 * @return {string} Each byte as the character of its number
 */
function latin1(bytes) {
	let text = ''
	for (let i = 0; i < bytes.length; i += 8192) {
		text += String.fromCharCode(...bytes.subarray(i, i + 8192))
	}
	return text
}

/**
 * @param {Uint8Array} bytes - The start of a DXF in text form
 * @return {string} The encoding its header names, Western European when it names none
 */
function declaredEncoding(bytes) {
	const page = /\$DWGCODEPAGE\s+3\s+(?:ANSI_|DOS|CP)?(\d+)/i.exec(latin1(bytes.subarray(0, HEADER_BYTES)))?.[1]
	return CODE_PAGES[page] ?? (/^(874|125\d)$/.test(page ?? '') ? `windows-${page}` : 'windows-1252')
}

/**
 * How a group's value is packed in a binary DXF, by its code (AutoCAD's DXF reference,
 * "Group Code Value Types").
 *
 * @param {number} code - The group code
 * @return {string} `text`, `chunk`, or the kind of number
 */
function packedAs(code) {
	const within = (from, to) => code >= from && code <= to
	if (within(10, 59) || within(110, 149) || within(210, 239) || within(460, 469) || within(1010, 1059)) {
		return 'double'
	}
	if (within(60, 79) || within(170, 179) || within(270, 289) || within(370, 389) || within(400, 409) || within(1060, 1070)) {
		return 'int16'
	}
	if (within(90, 99) || within(420, 429) || within(440, 459) || code === 1071) {
		return 'int32'
	}
	if (within(160, 169)) {
		return 'int64'
	}
	if (within(290, 299)) {
		return 'byte'
	}
	return within(310, 319) || code === 1004 ? 'chunk' : 'text'
}

/**
 * A binary DXF rewritten as a text one, its strings still in the file's encoding.
 *
 * @param {Uint8Array} bytes - The file
 * @return {Uint8Array} The same groups as lines
 * @throws {Error} When the file ends in the middle of a group
 */
function unpackBinary(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	let at = BINARY_SENTINEL.length
	// Codes are two bytes since AutoCAD R13. Before, one, with 255 marking a longer one: the
	// file starts with group 0, so its second byte is already the "S" of SECTION
	const wide = bytes[at + 1] === 0
	const lines = []
	while (at < bytes.length) {
		let code
		if (wide) {
			code = view.getInt16(at, true)
			at += 2
		} else {
			code = bytes[at++]
			if (code === 255) {
				code = view.getInt16(at, true)
				at += 2
			}
		}
		let value
		switch (packedAs(code)) {
		case 'double':
			value = String(view.getFloat64(at, true))
			at += 8
			break
		case 'int16':
			value = String(view.getInt16(at, true))
			at += 2
			break
		case 'int32':
			value = String(view.getInt32(at, true))
			at += 4
			break
		case 'int64':
			value = String(view.getBigInt64(at, true))
			at += 8
			break
		case 'byte':
			value = String(view.getUint8(at))
			at += 1
			break
		case 'chunk': {
			// Pictures and the like, which nothing here reads
			const length = view.getUint8(at)
			value = ''
			at += 1 + length
			break
		}
		default: {
			const end = bytes.indexOf(0, at)
			if (end === -1) {
				throw new Error('Binary DXF ends inside a string')
			}
			value = latin1(bytes.subarray(at, end))
			at = end + 1
		}
		}
		lines.push(String(code), value)
		if (code === 0 && value === 'EOF') {
			break
		}
	}
	const text = lines.join('\n') + '\n'
	const out = new Uint8Array(text.length)
	for (let i = 0; i < text.length; i++) {
		out[i] = text.charCodeAt(i)
	}
	return out
}

/**
 * @param {ArrayBuffer} buffer - A DXF file
 * @return {string} Its groups as text
 */
export function readDxfText(buffer) {
	let bytes = new Uint8Array(buffer)
	if (latin1(bytes.subarray(0, BINARY_SENTINEL.length)) === BINARY_SENTINEL) {
		bytes = unpackBinary(bytes)
	}
	try {
		// Programs write UTF-8 whatever version and code page the header claims, and text in
		// another encoding is next to never valid UTF-8, so the bytes are asked first
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
	} catch {
		return new TextDecoder(declaredEncoding(bytes)).decode(bytes)
	}
}
