/**
 * What scripts/update-cjk-fonts.mjs leaves out of a slice: the characters another slice is
 * asked for, and their outlines.
 */
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import opentype from 'opentype.js'
import { trimWoff } from '../../../scripts/woff-lib.mjs'
import { sliceCodePoints } from '../../../src/drawings/cjkSlices.js'
import { NAMES } from '../../../src/drawings/cjkSlices.data.js'

const FONTS = path.resolve(__dirname, '../../../fonts-cjk')
const read = (name) => fs.readFileSync(path.join(FONTS, `${name}.woff`))
const parse = (woff) => opentype.parse(new Uint8Array(woff).buffer)
const pointsOf = (font) => Object.keys(font.tables.cmap.glyphIndexMap).map(Number)

/** The tables of a WOFF, inflated, with what its directory says of each */
function tablesOf(woff) {
	return Object.fromEntries(Array.from({ length: woff.readUInt16BE(12) }, (_, i) => {
		const entry = 44 + i * 20
		const [offset, stored, length, checksum] = [4, 8, 12, 16].map((at) => woff.readUInt32BE(entry + at))
		const bytes = woff.subarray(offset, offset + stored)
		return [woff.toString('latin1', entry, entry + 4), { data: stored < length ? zlib.inflateSync(bytes) : bytes, length, checksum }]
	}))
}

function sum(data) {
	let total = 0
	for (let i = 0; i < data.length; i++) {
		total = (total + data[i] * 2 ** (24 - 8 * (i % 4))) % 2 ** 32
	}
	return total
}

describe.each(['sc', 'jp', 'kr'])('a trimmed slice of %s', (key) => {
	const woff = read(NAMES.find((name) => name.startsWith(`${key}-`) && sliceCodePoints(name).length > 80))
	const whole = parse(woff)
	const points = pointsOf(whole)
	const kept = points.filter((_, i) => i % 3 === 0)
	const trimmed = trimWoff(woff, kept)
	const font = parse(trimmed)

	test('has the characters kept, and no other', () => {
		expect(pointsOf(font).sort((a, b) => a - b)).toEqual([...kept].sort((a, b) => a - b))
	})

	test('draws and spaces them as before', () => {
		for (const point of kept) {
			const char = String.fromCodePoint(point)
			const [before, after] = [whole, font].map((each) => each.charToGlyph(char))
			expect(after.index).toBe(before.index)
			expect(after.advanceWidth).toBe(before.advanceWidth)
			expect(after.path.commands).toEqual(before.path.commands)
		}
	})

	test('is smaller, and as its directory says', () => {
		expect(trimmed.length).toBeLessThan(woff.length * 0.6)
		expect(trimmed.readUInt32BE(8)).toBe(trimmed.length)
		const tables = tablesOf(trimmed)
		expect(trimmed.readUInt32BE(16)).toBe(Object.values(tables).reduce((size, { data }) => size + ((data.length + 3) & ~3), 12 + 16 * Object.keys(tables).length))
		for (const [tag, { data, length, checksum }] of Object.entries(tables)) {
			expect([tag, data.length]).toEqual([tag, length])
			const summed = Buffer.from(data)
			if (tag === 'head') {
				summed.fill(0, 8, 12) // its own checksum is of the whole font
			}
			expect([tag, sum(summed)]).toEqual([tag, checksum])
		}
	})

	test('is a font whose own checksum is right', () => {
		const tables = Object.entries(tablesOf(trimmed))
		const directory = Buffer.alloc(12 + 16 * tables.length)
		const range = 16 * 2 ** Math.floor(Math.log2(tables.length))
		trimmed.copy(directory, 0, 4, 8);
		[tables.length, range, Math.log2(range / 16), 16 * tables.length - range].forEach((value, i) => directory.writeUInt16BE(value, 4 + 2 * i))
		let place = directory.length
		tables.forEach(([tag, { data, checksum }], i) => {
			directory.write(tag, 12 + 16 * i, 'latin1');
			[checksum, place, data.length].forEach((value, j) => directory.writeUInt32BE(value, 16 + 16 * i + 4 * j))
			place += (data.length + 3) & ~3
		})
		const padded = tables.map(([, { data }]) => Buffer.concat([data, Buffer.alloc(-data.length & 3)]))

		expect(sum(Buffer.concat([directory, ...padded]))).toBe(0xb1b0afba)
	})

	test('stays the same when it is trimmed again', () => {
		expect(trimWoff(trimmed, kept).equals(trimmed)).toBe(true)
	})
})

/** A TrueType font as a WOFF, its tables as they are */
function toWoff(ttf) {
	const count = ttf.readUInt16BE(4)
	const header = Buffer.alloc(44 + 20 * count)
	header.write('wOFF', 0, 'latin1')
	ttf.copy(header, 4, 0, 4)
	header.writeUInt16BE(count, 12)
	const parts = [header]
	let offset = header.length
	for (let i = 0; i < count; i++) {
		const entry = 12 + 16 * i
		const [checksum, from, length] = [4, 8, 12].map((at) => ttf.readUInt32BE(entry + at))
		const data = Buffer.alloc((length + 3) & ~3)
		ttf.copy(data, 0, from, from + length)
		ttf.copy(header, 44 + 20 * i, entry, entry + 4);
		[offset, length, length, checksum].forEach((value, j) => header.writeUInt32BE(value, 48 + 20 * i + 4 * j))
		parts.push(data)
		offset += data.length
	}
	header.writeUInt32BE(offset, 8)
	return Buffer.concat(parts)
}

test('a letter put together from others keeps them', () => {
	// None of the slices has one; DejaVu does, and the other way of writing where outlines are
	const woff = toWoff(fs.readFileSync(path.resolve(__dirname, '../../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf')))
	const whole = parse(woff)
	const font = parse(trimWoff(woff, [...'éẤǖ'].map((char) => char.codePointAt(0))))

	whole.charToGlyph('é').getPath()
	expect(whole.charToGlyph('é').isComposite).toBe(true)
	for (const char of 'éẤǖ') {
		const [before, after] = [whole, font].map((each) => each.charToGlyph(char).getPath(0, 0, 100).toPathData(3))
		expect(before.length).toBeGreaterThan(50)
		expect(after).toBe(before)
	}
	expect(font.charToGlyphIndex('o')).toBe(0)
})
