/**
 * Prusa's binary G-code, checked against the same print saved as text by PrusaSlicer.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { zlibSync } from 'three/examples/jsm/libs/fflate.module.js'
import { decodeBinaryGcode, isBinaryGcode } from '../../../src/gcode/binaryGcode.js'
import { unshrink } from '../../../src/gcode/heatshrink.js'
import { unpackMeat } from '../../../src/gcode/meatpack.js'
import { parseSlicerSummary } from '../../../src/printCheck/slicerSummary.js'
import GCodeLoader from '../../../src/loaders/types/gcode.js'

const fixture = (name) => new Uint8Array(readFileSync(path.resolve('tests/fixtures/gcode', name)))
// MeatPack leaves out spaces and the comments behind a command
const commands = (text) => text.split('\n').map((line) => line.replace(/;.*/, '').replace(/\s+/g, '')).filter(Boolean)
const text = (bytes) => new TextDecoder().decode(bytes)

const file = ({ checksum = 0, blocks }) => {
	const bytes = [0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0, checksum, 0]
	const u16 = (v) => [v & 255, v >> 8]
	const u32 = (v) => [...u16(v & 0xFFFF), ...u16(v >>> 16)]
	for (const { type = 1, compression = 0, encoding = 0, size, data } of blocks) {
		bytes.push(...u16(type), ...u16(compression), ...u32(size ?? data.length))
		if (compression) {
			bytes.push(...u32(data.length))
		}
		bytes.push(...u16(encoding), ...data, ...(checksum ? [0, 0, 0, 0] : []))
	}
	return Uint8Array.from(bytes)
}
const ascii = (value) => new TextEncoder().encode(value)

describe('decodeBinaryGcode', () => {
	it('gives the commands PrusaSlicer writes as text, every one', () => {
		const decoded = commands(decodeBinaryGcode(fixture('mini-cube.bgcode')))
		const plain = commands(text(fixture('mini-cube.gcode')))
		expect(decoded.length).toBeGreaterThan(2000)
		expect(decoded).toEqual(plain)
	})

	it('keeps what the slicer says about the print', () => {
		expect(parseSlicerSummary(decodeBinaryGcode(fixture('mini-cube.bgcode')))).toEqual({
			slicer: 'PrusaSlicer 2.8.1', printSeconds: 221, filamentMm: 252.22, filamentGrams: 0.75,
		})
	})

	it('reads blocks without compression and with deflate, with and without checksums', () => {
		const code = ascii('G1 X1 E1\n')
		for (const checksum of [0, 1]) {
			expect(decodeBinaryGcode(file({
				checksum,
				blocks: [{ data: code }, { compression: 1, size: code.length, data: zlibSync(code) }],
			}))).toBe('\nG1 X1 E1\n\nG1 X1 E1\n')
		}
	})

	it('gives what there is of a file cut short', () => {
		const whole = fixture('mini-cube.bgcode')
		expect(decodeBinaryGcode(whole.subarray(0, 12000))).toBe('')
		const two = file({ blocks: [{ data: ascii('G1 X1\n') }, { data: ascii('G1 X2\n') }] })
		expect(decodeBinaryGcode(two.subarray(0, two.length - 1))).toBe('\nG1 X1\n')
	})

	it('refuses what it does not know', () => {
		expect(() => decodeBinaryGcode(ascii('G1 X0 and more'))).toThrow('Not binary G-code')
		expect(() => decodeBinaryGcode(file({ checksum: 9, blocks: [] }))).toThrow('checksum')
		expect(() => decodeBinaryGcode(file({ blocks: [{ compression: 7, size: 1, data: [1] }] }))).toThrow('compression')
		expect(() => decodeBinaryGcode(file({ blocks: [{ encoding: 7, data: [1] }] }))).toThrow('encoding')
	})

	it('tells binary G-code from text', () => {
		expect(isBinaryGcode(fixture('mini-cube.bgcode').buffer.slice(0))).toBe(true)
		expect(isBinaryGcode(fixture('mini-cube.gcode'))).toBe(false)
		expect(isBinaryGcode(new Uint8Array(0))).toBe(false)
	})
})

describe('unshrink', () => {
	// "ab", then 4 bytes from 2 back: 1 01100001 1 01100010 0 00000000001 0011
	const bits = '1' + '01100001' + '1' + '01100010' + '0' + '00000000001' + '0011'
	const packed = Uint8Array.from(bits.padEnd(40, '0').match(/.{8}/g), (byte) => Number.parseInt(byte, 2))

	it('copies from what it wrote', () => {
		expect(text(unshrink(packed, 11, 4, 6))).toBe('ababab')
	})

	it('allocates no more than the data can hold, whatever size is claimed', () => {
		expect(unshrink(packed, 11, 4, 0xFFFFFFFF).buffer.byteLength).toBeLessThan(200)
	})
})

describe('unpackMeat', () => {
	it('copies what is not packed', () => {
		expect(text(unpackMeat(ascii('; a comment\n')))).toBe('; a comment\n')
	})

	it('unpacks pairs, whole characters and the E that stands for a space', () => {
		// G1 | X5 | Y+"1" | E. | 2\n, as G1X5Y1E.2
		const data = [0xFF, 0xFF, 251, 0xFF, 0xFF, 247, 0x1D, 0x5E, 0x1F, 89, 0xAB, 0xC2]
		expect(text(unpackMeat(Uint8Array.from(data)))).toBe('G1X5Y1E.2\n')
	})

	it('drops the padding of an odd line', () => {
		expect(text(unpackMeat(Uint8Array.from([0xFF, 0xFF, 251, 0x1D, 0xCC])))).toBe('G1\n')
	})
})

describe('the loader', () => {
	it('opens a .bgcode as the toolpath its text gives', async () => {
		const load = async (name) => (await new GCodeLoader().loadModel(fixture(name).buffer, {})).object3D
		const [binary, plain] = [await load('mini-cube.bgcode'), await load('mini-cube.gcode')]
		expect(binary.name).toBe('GCodeToolpath')
		const count = (group) => group.children.reduce((sum, line) => sum + line.geometry.attributes.position.count, 0)
		expect(count(binary)).toBeGreaterThan(2000)
		expect(count(binary)).toBe(count(plain))
		expect(binary.userData.slicerSummary.slicer).toBe('PrusaSlicer 2.8.1')
	})
})
