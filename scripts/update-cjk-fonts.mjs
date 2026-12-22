#!/usr/bin/env node
/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Writes fonts-cjk/ and src/drawings/cjkSlices.data.js from Fontsource's Noto Sans SC, JP
 * and KR: the fonts DXF text falls back to for Chinese, Japanese and Korean
 * (docs/superpowers/specs/2026-12-22-dxf-cjk-text-design.md).
 *
 * Fontsource cuts each font into the slices Google Fonts serves, in the regular weight.
 * A character is taken from the first font in FONTS that has it, and a slice is kept only
 * when it is the first to have some character. opentype.js can't inflate Fontsource's WOFF
 * tables, so each table is inflated and deflated again with Node's zlib.
 *
 * Run by hand: `node scripts/update-cjk-fonts.mjs`. It downloads the packages with
 * `npm pack` into a temporary folder, checks each against its pinned integrity, and
 * replaces fonts-cjk/ only once every slice is written. It prints what
 * fonts-cjk/README.md records.
 */

import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import zlib from 'node:zlib'
import opentype from 'opentype.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(root, 'fonts-cjk')
const DATA = path.join(root, 'src/drawings/cjkSlices.data.js')

/**
 * The fonts, in the order a character is looked for in them, and the integrity npm gives
 * each package. Simplified Chinese first, as most drawings in Han are; the others add what
 * it lacks: Japanese kanji and half-width katakana, Hangul, Hanja and more Traditional Han.
 * Noto Sans TC would add about 20 common Traditional characters more, for 1.8 MB.
 */
const FONTS = [
	{ key: 'sc', pkg: '@fontsource/noto-sans-sc@5.3.2', integrity: 'sha512-xtDKISO6CeW/gY7TlhAl6DGonszf4cxSqUyqeEOev+JjnKyJBVvnGq9ldXCyypcO3np86qI48Y8EYSwQ++sj2w==' },
	{ key: 'jp', pkg: '@fontsource/noto-sans-jp@5.3.2', integrity: 'sha512-u0L7ctzYPVNcNXSgnclPMaf/VTTmT5bE4FucRZFpQKnezCx9Q2HNFBgMGy6U6FfYkxdymu5WWstp3dxicyRsnA==' },
	{ key: 'kr', pkg: '@fontsource/noto-sans-kr@5.3.2', integrity: 'sha512-gCoLi2nOiym9pniPK9UQXMHZmRu8ZNJgn72DU7hfOXPtTmiz81cBUWZkxCJtbpU5zPiHXzoLmjRRsrgUXPUtCg==' },
]
/** Below this, DejaVu has every character these fonts have (Latin, Greek, Cyrillic). */
const FIRST = 0x1100

/**
 * @param {string} list - A CSS unicode-range, such as `U+4e00-4e01,U+4e03`
 * @return {number[][]} Its ranges, first and last code point
 */
function parseRange(list) {
	return list.split(',').map((part) => {
		const [first, last = first] = part.trim().replace(/^U\+/i, '').split('-')
		return [parseInt(first, 16), parseInt(last, 16)]
	})
}

/**
 * The same WOFF with each table deflated by zlib, and no metadata or private data.
 *
 * @param {Buffer} woff - A WOFF 1 file
 * @return {Buffer} One opentype.js reads
 */
export function redeflateWoff(woff) {
	const count = woff.readUInt16BE(12)
	const tables = []
	for (let i = 0; i < count; i++) {
		const entry = 44 + i * 20
		const offset = woff.readUInt32BE(entry + 4)
		const compressed = woff.readUInt32BE(entry + 8)
		const original = woff.readUInt32BE(entry + 12)
		const stored = woff.subarray(offset, offset + compressed)
		const data = compressed < original ? zlib.inflateSync(stored) : Buffer.from(stored)
		const deflated = zlib.deflateSync(data, { level: 9 })
		tables.push({ entry: woff.subarray(entry, entry + 20), data: deflated.length < data.length ? deflated : data })
	}
	const size = tables.reduce((sum, { data }) => sum + ((data.length + 3) & ~3), 44 + 20 * count)
	const out = Buffer.alloc(size)
	woff.copy(out, 0, 0, 44)
	out.writeUInt32BE(size, 8)
	out.fill(0, 24, 44) // metadata and private data: none
	let offset = 44 + 20 * count
	tables.forEach(({ entry, data }, i) => {
		const at = 44 + i * 20
		entry.copy(out, at)
		out.writeUInt32BE(offset, at + 4)
		out.writeUInt32BE(data.length, at + 8)
		data.copy(out, offset)
		offset += (data.length + 3) & ~3
	})
	return out
}

/**
 * @param {number[][]} ranges - Sorted, disjoint ranges of code points
 * @return {string} Each range as the distance from the end of the last, in hexadecimal,
 *   and `-` its length less one when it is longer than one; separated by spaces
 */
function encode(ranges) {
	let last = 0
	return ranges.map(([first, end]) => {
		const item = (first - last).toString(16) + (end > first ? `-${(end - first).toString(16)}` : '')
		last = end
		return item
	}).join(' ')
}

/** @param {number[]} points - Sorted code points @return {number[][]} As ranges */
function toRanges(points) {
	const ranges = []
	for (const point of points) {
		const last = ranges.at(-1)
		if (last && last[1] === point - 1) {
			last[1] = point
		} else {
			ranges.push([point, point])
		}
	}
	return ranges
}

function main() {
	const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cjk-fonts-'))
	try {
		const staged = path.join(temp, 'out')
		fs.mkdirSync(staged)
		const owner = new Map()
		const names = []
		const report = []
		for (const { key, pkg, integrity } of FONTS) {
			const packed = execFileSync('npm', ['pack', pkg, '--ignore-scripts', '--pack-destination', temp, '--json'], { encoding: 'utf8' })
			const [{ filename, integrity: found }] = JSON.parse(packed)
			if (found !== integrity) {
				throw new Error(`${pkg} is ${found}, not the ${integrity || '(none pinned)'} pinned in FONTS`)
			}
			const tarball = path.join(temp, filename)
			const dir = path.join(temp, key)
			fs.mkdirSync(dir)
			execFileSync('tar', ['-xzf', tarball, '-C', dir])
			const pkgDir = path.join(dir, 'package')
			const slices = Object.entries(JSON.parse(fs.readFileSync(path.join(pkgDir, 'unicode.json'), 'utf8')))
				.filter(([slice]) => /^\[\d+\]$/.test(slice))
				.map(([slice, list]) => [Number(slice.slice(1, -1)), parseRange(list)])
				.sort(([a], [b]) => a - b)
			for (const [number, ranges] of slices) {
				const name = `${key}-${number}`
				const woff = redeflateWoff(fs.readFileSync(path.join(pkgDir, 'files', `noto-sans-${key}-${number}-400-normal.woff`)))
				fs.writeFileSync(path.join(staged, `${name}.woff`), woff)
				// Fontsource's ranges name characters a slice doesn't have: what counts is the font's own
				const glyphs = opentype.parse(new Uint8Array(woff).buffer).tables.cmap.glyphIndexMap
				const index = names.push(name) - 1
				for (const [first, last] of ranges) {
					for (let point = Math.max(first, FIRST); point <= last; point++) {
						if (glyphs[point] && !owner.has(point)) {
							owner.set(point, index)
						}
					}
				}
			}
			const licence = fs.readFileSync(path.join(pkgDir, 'LICENSE'), 'utf8')
			if (fs.existsSync(path.join(staged, 'LICENSE')) && fs.readFileSync(path.join(staged, 'LICENSE'), 'utf8') !== licence) {
				throw new Error(`${pkg} has a licence of its own: keep it beside the other`)
			}
			fs.writeFileSync(path.join(staged, 'LICENSE'), licence)
			report.push(`${pkg}  ${found}`)
		}

		// A slice that is not the first to have any character is never fetched
		const points = names.map(() => [])
		for (const [point, index] of [...owner].sort(([a], [b]) => a - b)) {
			points[index].push(point)
		}
		const kept = names.map((name, index) => ({ name, points: points[index] })).filter(({ points: own }) => own.length > 0)

		fs.mkdirSync(OUT, { recursive: true })
		for (const file of fs.readdirSync(OUT).filter((name) => name.endsWith('.woff') || name === 'LICENSE')) {
			fs.rmSync(path.join(OUT, file))
		}
		for (const { name } of kept) {
			fs.copyFileSync(path.join(staged, `${name}.woff`), path.join(OUT, `${name}.woff`))
		}
		fs.copyFileSync(path.join(staged, 'LICENSE'), path.join(OUT, 'LICENSE'))
		fs.writeFileSync(DATA, `/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Written by scripts/update-cjk-fonts.mjs: do not edit.

/** The slices of fonts-cjk/, in the order a character is looked for in them. */
export const NAMES = [${kept.map(({ name }) => `'${name}'`).join(', ')}]

/** The code points of each slice, separated by \`|\`, as cjkSlices.js reads them. */
export const RANGES = '${kept.map(({ points: own }) => encode(toRanges(own))).join('|')}'
`)
		const sizes = kept.map(({ name }) => fs.statSync(path.join(OUT, `${name}.woff`)).size)
		console.log(report.join('\n'))
		for (const { key } of FONTS) {
			const count = kept.filter(({ name }) => name.startsWith(`${key}-`)).length
			console.log(`${key}: ${count} slices`)
		}
		console.log(`${kept.length} slices, ${(sizes.reduce((a, b) => a + b, 0) / 1e6).toFixed(2)} MB, ${(Math.min(...sizes) / 1024).toFixed(1)} to ${(Math.max(...sizes) / 1024).toFixed(1)} KB each, ${owner.size} characters`)
	} finally {
		fs.rmSync(temp, { recursive: true, force: true })
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	main()
}
