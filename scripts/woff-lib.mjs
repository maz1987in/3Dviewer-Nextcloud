/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * How scripts/update-cjk-fonts.mjs rewrites the slices of a font: their tables deflated by
 * Node's zlib, and without the characters they are never asked for.
 */

import { Buffer } from 'node:buffer'
import zlib from 'node:zlib'
import opentype from 'opentype.js'

/**
 * @param {Buffer} woff - A WOFF 1 file
 * @return {{tag: string, data: Buffer}[]} Its tables, inflated, in the order it has them
 */
function readTables(woff) {
	return Array.from({ length: woff.readUInt16BE(12) }, (_, i) => {
		const entry = 44 + i * 20
		const offset = woff.readUInt32BE(entry + 4)
		const compressed = woff.readUInt32BE(entry + 8)
		const stored = woff.subarray(offset, offset + compressed)
		const data = compressed < woff.readUInt32BE(entry + 12) ? zlib.inflateSync(stored) : stored
		return { tag: woff.toString('latin1', entry, entry + 4), data: Buffer.from(data) }
	})
}

/** @param {Buffer} data - A table @return {number} Its checksum: the sum of its 32-bit words */
function checksum(data) {
	const words = Buffer.alloc((data.length + 3) & ~3)
	data.copy(words)
	let sum = 0
	for (let at = 0; at < words.length; at += 4) {
		sum = (sum + words.readUInt32BE(at)) >>> 0
	}
	return sum
}

/**
 * @param {Buffer} woff - The WOFF the tables came from, for its header
 * @param {{tag: string, data: Buffer}[]} tables - Its tables
 * @return {Buffer} A WOFF of them, each deflated by zlib, with no metadata or private data
 */
function writeWoff(woff, tables) {
	// The font the WOFF stands for: its directory, whose sum goes into the font's own checksum
	const range = 16 * 2 ** Math.floor(Math.log2(tables.length))
	const directory = Buffer.alloc(12 + 16 * tables.length)
	woff.copy(directory, 0, 4, 8)
	directory.writeUInt16BE(tables.length, 4)
	directory.writeUInt16BE(range, 6)
	directory.writeUInt16BE(Math.log2(range / 16), 8)
	directory.writeUInt16BE(16 * tables.length - range, 10)
	const head = tables.find(({ tag }) => tag === 'head').data
	head.writeUInt32BE(0, 8)
	let place = directory.length
	const sums = tables.map(({ tag, data }, i) => {
		const sum = checksum(data)
		directory.write(tag, 12 + 16 * i, 'latin1')
		directory.writeUInt32BE(sum, 16 + 16 * i)
		directory.writeUInt32BE(place, 20 + 16 * i)
		directory.writeUInt32BE(data.length, 24 + 16 * i)
		place += (data.length + 3) & ~3
		return sum
	})
	head.writeUInt32BE((0xb1b0afba - sums.reduce((a, b) => a + b, checksum(directory))) >>> 0, 8)

	const stored = tables.map(({ data }) => {
		const deflated = zlib.deflateSync(data, { level: 9 })
		return deflated.length < data.length ? deflated : data
	})
	const size = stored.reduce((sum, data) => sum + ((data.length + 3) & ~3), 44 + 20 * tables.length)
	const out = Buffer.alloc(size)
	woff.copy(out, 0, 0, 24) // the rest of the header, about metadata and private data, is none
	out.writeUInt32BE(size, 8)
	out.writeUInt16BE(tables.length, 12)
	out.writeUInt32BE(place, 16)
	let offset = 44 + 20 * tables.length
	tables.forEach(({ tag, data }, i) => {
		const at = 44 + i * 20
		out.write(tag, at, 'latin1')
		out.writeUInt32BE(offset, at + 4)
		out.writeUInt32BE(stored[i].length, at + 8)
		out.writeUInt32BE(data.length, at + 12)
		out.writeUInt32BE(sums[i], at + 16)
		stored[i].copy(out, offset)
		offset += (stored[i].length + 3) & ~3
	})
	return out
}

/**
 * The same WOFF with each table deflated by zlib, and no metadata or private data.
 *
 * @param {Buffer} woff - A WOFF 1 file
 * @return {Buffer} One opentype.js reads
 */
export function redeflateWoff(woff) {
	return writeWoff(woff, readTables(woff))
}

/**
 * @param {Map<number, number>} glyphs - Code points, sorted, and their glyphs
 * @return {Buffer} A `cmap` table of them: one subtable of format 12, for all of Unicode
 */
function characterMap(glyphs) {
	const groups = []
	for (const [point, glyph] of glyphs) {
		const last = groups.at(-1)
		if (last && point === last[1] + 1 && glyph === last[2] + point - last[0]) {
			last[1] = point
		} else {
			groups.push([point, point, glyph])
		}
	}
	const table = Buffer.alloc(28 + 12 * groups.length)
	table.writeUInt16BE(1, 2) // one subtable: Windows, all of Unicode, right after this
	table.writeUInt16BE(3, 4)
	table.writeUInt16BE(10, 6)
	table.writeUInt32BE(12, 8)
	table.writeUInt16BE(12, 12) // format 12
	table.writeUInt32BE(16 + 12 * groups.length, 16)
	table.writeUInt32BE(groups.length, 24)
	groups.flat().forEach((value, i) => table.writeUInt32BE(value, 28 + 4 * i))
	return table
}

/**
 * @param {Buffer} glyph - A glyph's outline
 * @return {number[]} The glyphs it is put together from; none for one with an outline of its own
 */
function componentsOf(glyph) {
	const parts = []
	if (glyph.length === 0 || glyph.readInt16BE(0) >= 0) {
		return parts
	}
	for (let at = 10, more = true; more;) {
		const flags = glyph.readUInt16BE(at)
		parts.push(glyph.readUInt16BE(at + 2))
		// The offsets, in words or bytes, then a scale: one, one each way, or a matrix
		at += 4 + (flags & 0x1 ? 4 : 2) + (flags & 0x8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0)
		more = Boolean(flags & 0x20)
	}
	return parts
}

/**
 * A slice with only some of its characters: the others leave its character map, and their
 * outlines are emptied. Every glyph keeps its number, so nothing else in the font changes.
 *
 * @param {Buffer} woff - A WOFF 1 file with TrueType outlines
 * @param {number[]} points - The code points to keep
 * @return {Buffer} The smaller WOFF
 */
export function trimWoff(woff, points) {
	const tables = readTables(woff)
	const table = (name) => tables.find(({ tag }) => tag === name)
	const { glyphIndexMap } = opentype.parse(new Uint8Array(woff).buffer).tables.cmap
	const glyphs = new Map([...points].sort((a, b) => a - b).map((point) => [point, glyphIndexMap[point]]))

	const long = table('head').data.readInt16BE(50) === 1
	const loca = table('loca').data
	const start = (glyph) => (long ? loca.readUInt32BE(4 * glyph) : 2 * loca.readUInt16BE(2 * glyph))
	const count = loca.length / (long ? 4 : 2) - 1
	const outline = (glyph) => table('glyf').data.subarray(start(glyph), start(glyph + 1))

	const used = new Set([0, ...glyphs.values()]) // 0 is what stands for a missing character
	for (const glyph of used) { // a Set is walked on to what is added on the way
		componentsOf(outline(glyph)).forEach((part) => used.add(part))
	}
	const kept = []
	const places = Buffer.alloc(loca.length)
	let end = 0
	for (let glyph = 0; glyph <= count; glyph++) {
		if (long) {
			places.writeUInt32BE(end, 4 * glyph)
		} else {
			places.writeUInt16BE(end / 2, 2 * glyph)
		}
		if (glyph < count && used.has(glyph)) {
			kept.push(outline(glyph))
			end += kept.at(-1).length
		}
	}
	const changed = { cmap: characterMap(glyphs), glyf: Buffer.concat(kept), loca: places }
	return writeWoff(woff, tables.map(({ tag, data }) => ({ tag, data: changed[tag] ?? data })))
}
