/**
 * @jest-environment node
 */
/**
 * How large a .sog becomes once it is unpacked, read from its meta.json before Spark starts:
 * the file itself is ten to twenty times smaller, so its size says nothing of the memory.
 */
import fs from 'node:fs'
import path from 'node:path'
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { sogUnpackedSize } from '../../../src/splats/sogSize.js'

const grid = fs.readFileSync(path.join(__dirname, '../../fixtures/splats/grid.sog'))
const sog = (meta, { name = 'meta.json', level = 6 } = {}) => zipSync({ 'a.webp': new Uint8Array(100), [name]: [strToU8(JSON.stringify(meta)), { level }], 'z.webp': new Uint8Array(3) })

test('counts the splats of a download and of the thumbnailer\'s bytes', async () => {
	const size = await sogUnpackedSize(new Blob([grid]))

	expect(size).toBe(36_000)
	expect(await sogUnpackedSize(new Uint8Array(grid))).toBe(size)
})

test('reads a compressed meta.json, in a folder, and a version 1 file\'s shape', async () => {
	expect(await sogUnpackedSize(sog({ version: 2, count: 10 }, { name: 'scene/meta.json' }))).toBe(360)
	expect(await sogUnpackedSize(sog({ means: { shape: [20, 3] } }, { level: 0 }))).toBe(720)
})

test('counts the harmonics, which take more than the splats', async () => {
	expect(await sogUnpackedSize(sog({ version: 2, count: 10, shN: { count: 65536 } }))).toBe(800)
})

test('finds the list of files behind a comment at the end of the zip', async () => {
	const zip = sog({ version: 2, count: 10 })
	const commented = new Uint8Array(zip.length + 500)
	commented.set(zip)
	new DataView(commented.buffer).setUint16(zip.length - 2, 500, true)

	expect(await sogUnpackedSize(commented)).toBe(360)
})

test.each([
	['nothing', new Uint8Array(0)],
	['noise', Uint8Array.from({ length: 5000 }, (_, i) => (i * 97 + 13) & 0xff)],
	['a file cut short', new Uint8Array(grid.subarray(0, 9000))],
	['a zip without meta.json', zipSync({ 'a.webp': new Uint8Array(4) })],
	['a meta.json that is no object', sog(null)],
	['a count that is none', sog({ version: 2, count: 'many' })],
])('leaves %s for Spark to refuse', async (_, bytes) => {
	expect(await sogUnpackedSize(bytes)).toBeNull()
})

test('a list of files pointing out of the file is left too', async () => {
	const zip = sog({ version: 2, count: 10 })
	new DataView(zip.buffer).setUint32(zip.length - 6, 0xfffffff0, true)

	expect(await sogUnpackedSize(zip)).toBeNull()
})
