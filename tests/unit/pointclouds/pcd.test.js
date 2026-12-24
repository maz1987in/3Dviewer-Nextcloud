/**
 * @jest-environment node
 */
/**
 * PCD, the Point Cloud Library's format: ASCII, binary and binary_compressed, with packed
 * colours, an intensity and labels. three's own PCDLoader reads each fixture too, so the
 * fixtures are checked by something other than the reader under test.
 */
import fs from 'node:fs'
import path from 'node:path'
import { PCDLoader } from 'three/examples/jsm/loaders/PCDLoader.js'
import { read } from '../../../src/pointclouds/readers/pcd.js'
import { ScanError } from '../../../src/pointclouds/scanFormats.js'

const bytes = (name) => fs.readFileSync(path.join(__dirname, '../../fixtures/pointclouds', name))
const blob = (data) => new Blob([data])
const round = (values) => Array.from(values, (v) => Math.round(v * 1000) / 1000)

test.each(['cube-ascii.pcd', 'cube-binary.pcd', 'cube-compressed.pcd'])('%s: the same points and colours three reads', async (name) => {
	const data = bytes(name)
	const three = new PCDLoader().parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
	const theirs = three.geometry.getAttribute('position').array

	const { sink, format, unit } = await read(blob(data), { budget: 5000 })

	expect(format).toBe('pcd')
	expect(unit).toBeNull()
	expect(sink.count).toBe(1000)
	expect(round(sink.positions.map((v, i) => v + sink.origin[i % 3]))).toEqual(round(theirs))
	expect(Array.from(sink.colors.slice(-3))).toEqual([255, 255, 255])
	// Labelled ground (2) below z = 1 and building (6) above, as the fixture writes them
	const labels = Array.from(sink.classification)
	expect(labels.every((label, i) => label === (sink.positions[i * 3 + 2] + sink.origin[2] < 1 ? 2 : 6))).toBe(true)
	expect(new Set(labels)).toEqual(new Set([2, 6]))
})

test('thins evenly to the budget', async () => {
	const { sink } = await read(blob(bytes('cube-binary.pcd')), { budget: 100 })

	expect(sink.count).toBe(100)
	expect(sink.total).toBe(1000)
})

test('a header with doubled spaces and an intensity', async () => {
	const file = 'VERSION .7\nFIELDS x  y  z intensity\nSIZE 4 4 4 4\nTYPE F F F F\nCOUNT 1 1 1 1\nWIDTH 2\nHEIGHT 1\nPOINTS 2\nDATA ascii\n1  2  3 0.5\n4 5 6 0.25\n'

	const { sink } = await read(blob(file), { budget: 10 })

	expect(sink.count).toBe(2)
	expect(Array.from(sink.positions)).toEqual([0, 0, 0, 3, 3, 3])
	expect(Array.from(sink.intensity)).toEqual([32768, 16384])
})

test('an organised cloud\'s empty points (NaN) are left out', async () => {
	const file = 'FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nWIDTH 3\nHEIGHT 1\nPOINTS 3\nDATA ascii\n1 2 3\nnan nan nan\n4 5 6\n'

	const { sink } = await read(blob(file), { budget: 10 })

	expect(sink.count).toBe(2)
})

test('a data kind PCD doesn\'t have is refused', async () => {
	const file = 'FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nWIDTH 1\nHEIGHT 1\nPOINTS 1\nDATA zipped\n'

	await expect(read(blob(file), { budget: 10 })).rejects.toBeInstanceOf(ScanError)
})

test('a file without x, y and z is refused', async () => {
	const file = 'FIELDS a b\nSIZE 4 4\nTYPE F F\nWIDTH 1\nHEIGHT 1\nPOINTS 1\nDATA ascii\n1 2\n'

	await expect(read(blob(file), { budget: 10 })).rejects.toThrow('x, y and z')
})

/** A binary_compressed header and its two sizes, with `points` points of x y z. */
function compressedHeader(points, compressedSize, decompressedSize, body = new Uint8Array(0)) {
	const head = new TextEncoder().encode(`FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nWIDTH ${points}\nHEIGHT 1\nPOINTS ${points}\nDATA binary_compressed\n`)
	const sizes = new Uint8Array(8)
	new DataView(sizes.buffer).setUint32(0, compressedSize, true)
	new DataView(sizes.buffer).setUint32(4, decompressedSize, true)
	return new Blob([head, sizes, body])
}

// A crafted file must not make the reader allocate gigabytes before reading anything
test('a compressed PCD that claims more than LZF can expand to is refused', async () => {
	const points = 300_000_000
	await expect(read(compressedHeader(points, 16, points * 12, new Uint8Array(16)), { budget: 10 })).rejects.toThrow('compressed data')
})

test('compressed data longer than the file is refused', async () => {
	await expect(read(compressedHeader(10, 1_000_000, 120, new Uint8Array(16)), { budget: 10 })).rejects.toThrow('compressed data')
})

test('a compressed PCD over 1 GB once decompressed is refused', async () => {
	const points = 100_000_000
	const big = compressedHeader(points, 20_000_000, points * 12)
	Object.defineProperty(big, 'size', { value: 30_000_000 })

	await expect(read(big, { budget: 10 })).rejects.toThrow('too large')
})

test('a binary PCD claiming more points than it holds reads what is there', async () => {
	const head = new TextEncoder().encode('FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nWIDTH 1000000\nHEIGHT 1\nPOINTS 1000000\nDATA binary\n')
	const body = new Float32Array([1, 2, 3, 4, 5, 6])

	// Thinned against the count it claims, the two real points would be thinned away
	const { sink } = await read(new Blob([head, body]), { budget: 10 })

	expect(sink.count).toBe(2)
})

test('a negative point count is refused, not a crash', async () => {
	const file = 'FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nWIDTH 1\nHEIGHT 1\nPOINTS -5\nDATA ascii\n1 2 3\n'

	await expect(read(new Blob([file]), { budget: 10 })).rejects.toBeInstanceOf(ScanError)
})

test('an ASCII PCD with no line breaks is refused', async () => {
	const file = 'FIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nWIDTH 40000\nHEIGHT 1\nPOINTS 40000\nDATA ascii\n' + '1 2 3\r'.repeat(40000)

	await expect(read(blob(file), { budget: 10 })).rejects.toThrow('line')
})

describe('a field the viewer does not read, of a type PCD does not document (64-bit timestamps)', () => {
	const header = (data, { type = 'F F F U', size = '4 4 4 8' } = {}) => `FIELDS x y z timestamp\nSIZE ${size}\nTYPE ${type}\nCOUNT 1 1 1 1\nWIDTH 2\nHEIGHT 1\nPOINTS 2\nDATA ${data}\n`
	const values = [[1, 2, 3], [4, 6, 8]]
	const expected = [0, 0, 0, 3, 4, 5]

	test('ascii', async () => {
		const { sink } = await read(blob(`${header('ascii')}1 2 3 1700000000000000001\n4 6 8 1700000000000000002\n`), { budget: 10 })

		expect(Array.from(sink.positions)).toEqual(expected)
	})

	test('binary', async () => {
		const body = new DataView(new ArrayBuffer(40))
		values.forEach((point, p) => {
			point.forEach((v, a) => body.setFloat32(p * 20 + a * 4, v, true))
			body.setBigUint64(p * 20 + 12, 1700000000000000001n, true)
		})

		const { sink } = await read(new Blob([header('binary'), body]), { budget: 10 })

		expect(Array.from(sink.positions)).toEqual(expected)
	})

	test('binary_compressed', async () => {
		// Each field's values together, as LZF's plain runs of up to 32 bytes
		const body = new DataView(new ArrayBuffer(40))
		values.forEach((point, p) => point.forEach((v, a) => body.setFloat32(a * 8 + p * 4, v, true)))
		const plain = new Uint8Array(body.buffer)
		const packed = new Uint8Array([31, ...plain.slice(0, 32), 7, ...plain.slice(32)])
		const sizes = new Uint32Array([packed.length, plain.length])

		const { sink } = await read(new Blob([header('binary_compressed'), sizes, packed]), { budget: 10 })

		expect(Array.from(sink.positions)).toEqual(expected)
	})

	test('a position of such a type is still refused', async () => {
		await expect(read(blob(`${header('ascii', { type: 'U F F F', size: '8 4 4 4' })}1 2 3 4\n`), { budget: 10 })).rejects.toThrow('U8')
	})

	test.each(['4 4 4 0', '4 4 4 -12', '4 4 4 x', '4 4 4 1.5'])('sizes of %s are refused', async (size) => {
		await expect(read(blob(`${header('binary', { size })}aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`), { budget: 10 })).rejects.toBeInstanceOf(ScanError)
	})
})
