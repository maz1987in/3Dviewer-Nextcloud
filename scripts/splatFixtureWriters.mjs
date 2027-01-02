/**
 * Writers for the splat layouts the viewer opens, for the fixtures in
 * tests/fixtures/splats/. Each takes splats as plain values:
 * { position: [x, y, z], colour: [r, g, b] (0–1), opacity (0–1), scale (one size, in
 * metres), rotation: [w, x, y, z] }.
 *
 * - `.splat`: antimatter15/splat (MIT), 32 bytes a splat.
 * - `.ply`: the 3D Gaussian Splatting layout (graphdeco-inria), as its training writes it.
 * - `.spz`: Niantic's spz (MIT), version 2, gzipped.
 * - `.ksplat`: mkkellogg/GaussianSplats3D (MIT), version 0.1, uncompressed (level 0).
 * - `.sog`: PlayCanvas's SOG, version 2 or 3, bundled: a zip of meta.json and lossless WebP pictures.
 */
import zlib from 'node:zlib'
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'

/** The zeroth spherical-harmonic basis: colour = 0.5 + SH_C0 × f_dc. */
const SH_C0 = 0.28209479177387814

const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)))
const logit = (p) => Math.log(p / (1 - p))

/**
 * @param {object[]} splats - The splats
 * @return {Uint8Array} A .splat file
 */
export function splatFile(splats) {
	const out = new Uint8Array(splats.length * 32)
	const view = new DataView(out.buffer)
	splats.forEach((s, i) => {
		const at = i * 32
		s.position.forEach((v, k) => view.setFloat32(at + k * 4, v, true))
		for (let k = 0; k < 3; k++) {
			view.setFloat32(at + 12 + k * 4, s.scale, true)
		}
		s.colour.forEach((v, k) => { out[at + 24 + k] = clampByte(v * 255) })
		out[at + 27] = clampByte(s.opacity * 255)
		s.rotation.forEach((v, k) => { out[at + 28 + k] = clampByte(v * 128 + 128) })
	})
	return out
}

/**
 * @param {object[]} splats - The splats
 * @param {object} [options] - How to write them
 * @param {0|3} [options.sh] - Spherical-harmonic degree; 3 writes 45 zero coefficients
 * @return {Uint8Array} A binary little-endian 3DGS .ply file
 */
export function splatPly(splats, { sh = 0 } = {}) {
	const names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2']
	if (sh === 3) {
		for (let k = 0; k < 45; k++) {
			names.push(`f_rest_${k}`)
		}
	}
	names.push('opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3')
	const header = new TextEncoder().encode(['ply', 'format binary_little_endian 1.0', `element vertex ${splats.length}`, ...names.map((n) => `property float ${n}`), 'end_header', ''].join('\n'))
	const body = new DataView(new ArrayBuffer(splats.length * names.length * 4))
	splats.forEach((s, i) => {
		const values = [...s.position, 0, 0, 0, ...s.colour.map((c) => (c - 0.5) / SH_C0)]
		if (sh === 3) {
			values.push(...new Array(45).fill(0))
		}
		values.push(logit(s.opacity), Math.log(s.scale), Math.log(s.scale), Math.log(s.scale), ...s.rotation)
		values.forEach((v, k) => body.setFloat32((i * names.length + k) * 4, v, true))
	})
	const out = new Uint8Array(header.length + body.byteLength)
	out.set(header)
	out.set(new Uint8Array(body.buffer), header.length)
	return out
}

/**
 * @param {object[]} splats - The splats
 * @return {Uint8Array} An .spz file: version 2, degree 0, 12 fractional bits, gzipped
 */
export function spzFile(splats) {
	const n = splats.length
	const FRACTIONAL_BITS = 12
	const raw = new Uint8Array(16 + n * 19)
	const view = new DataView(raw.buffer)
	view.setUint32(0, 0x5053474e, true)
	view.setUint32(4, 2, true)
	view.setUint32(8, n, true)
	raw[12] = 0
	raw[13] = FRACTIONAL_BITS
	raw[14] = 0
	raw[15] = 0
	const positions = 16
	const alphas = positions + n * 9
	const colours = alphas + n
	const scales = colours + n * 3
	const rotations = scales + n * 3
	splats.forEach((s, i) => {
		s.position.forEach((v, k) => {
			const fixed = Math.round(v * (1 << FRACTIONAL_BITS)) & 0xffffff
			const at = positions + (i * 3 + k) * 3
			raw[at] = fixed & 0xff
			raw[at + 1] = (fixed >> 8) & 0xff
			raw[at + 2] = (fixed >> 16) & 0xff
		})
		raw[alphas + i] = clampByte(s.opacity * 255)
		s.colour.forEach((c, k) => { raw[colours + i * 3 + k] = clampByte(((c - 0.5) / SH_C0) * 0.15 * 255 + 127.5) })
		for (let k = 0; k < 3; k++) {
			raw[scales + i * 3 + k] = clampByte((Math.log(s.scale) + 10) * 16)
		}
		// x y z of the unit quaternion whose w is not negative
		const [w, x, y, z] = s.rotation
		const sign = w < 0 ? -1 : 1
		;[x, y, z].forEach((v, k) => { raw[rotations + i * 3 + k] = clampByte(sign * v * 127.5 + 127.5) })
	})
	return new Uint8Array(zlib.gzipSync(raw))
}

/**
 * @param {object[]} splats - The splats
 * @return {Uint8Array} A .ksplat file: one section, compression level 0, degree 0
 */
export function ksplatFile(splats) {
	const HEADER = 4096
	const SECTION_HEADER = 1024
	const BYTES_PER_SPLAT = 44
	const n = splats.length
	const out = new Uint8Array(HEADER + SECTION_HEADER + n * BYTES_PER_SPLAT)
	const view = new DataView(out.buffer)
	// Version 0.1; sections (at most, and held); splats (at most, and held); level
	out[1] = 1
	;[1, 1, n, n].forEach((v, k) => view.setUint32(4 + k * 4, v, true))
	view.setUint16(20, 0, true)
	// The section: splats (held, and at most), and no buckets, which only the levels above use
	view.setUint32(HEADER, n, true)
	view.setUint32(HEADER + 4, n, true)
	view.setUint32(HEADER + 28, n * BYTES_PER_SPLAT, true)
	splats.forEach((s, i) => {
		const at = HEADER + SECTION_HEADER + i * BYTES_PER_SPLAT
		;[...s.position, s.scale, s.scale, s.scale, ...s.rotation].forEach((v, k) => view.setFloat32(at + k * 4, v, true))
		s.colour.forEach((v, k) => { out[at + 40 + k] = clampByte(v * 255) })
		out[at + 43] = clampByte(s.opacity * 255)
	})
	return out
}

/**
 * A lossless WebP (VP8L) of the plainest kind: no transforms, and codes of 8 bits for every
 * value, so the picture is about as large as its pixels.
 *
 * @param {number} width - Pixels across
 * @param {number} height - Pixels down
 * @param {Uint8Array} rgba - The pixels
 * @return {Uint8Array} The file
 */
export function losslessWebp(width, height, rgba) {
	const bytes = []
	let bits = 0
	let held = 0
	const put = (value, count) => {
		for (let k = 0; k < count; k++) {
			bits |= ((value >> k) & 1) << held
			if (++held === 8) {
				bytes.push(bits)
				bits = 0
				held = 0
			}
		}
	}
	put(0x2f, 8)
	put(width - 1, 14)
	put(height - 1, 14)
	put(1, 1) // has alpha
	put(0, 3) // version
	put(0, 1) // no transform
	put(0, 1) // no colour cache
	put(0, 1) // one set of codes
	// A prefix code that gives each of 256 values 8 bits, then `rest` values none
	const eightBits = (rest) => {
		put(0, 1)
		// Lengths are written with two symbols of one bit: 8 (as 0), and 18, a run of zeros (as 1).
		// Their places in the format's order are 11 and 1
		put(12 - 4, 4)
		for (let k = 0; k < 12; k++) {
			put(k === 1 || k === 11 ? 1 : 0, 3)
		}
		put(0, 1)
		for (let k = 0; k < 256; k++) {
			put(0, 1)
		}
		if (rest > 0) {
			put(1, 1)
			put(rest - 11, 7)
		}
	}
	eightBits(24) // green, and the lengths of copies
	eightBits(0) // red
	eightBits(0) // blue
	eightBits(0) // alpha
	put(1, 1) // distances: a single symbol, 0, of no bits
	put(0, 3)
	const value = (v) => {
		for (let k = 7; k >= 0; k--) {
			put((v >> k) & 1, 1)
		}
	}
	for (let i = 0; i < width * height; i++) {
		;[1, 0, 2, 3].forEach((c) => value(rgba[i * 4 + c]))
	}
	put(0, (8 - held) % 8)

	const padded = bytes.length + (bytes.length % 2)
	const out = new Uint8Array(20 + padded)
	const view = new DataView(out.buffer)
	out.set(strToU8('RIFF'), 0)
	view.setUint32(4, 12 + padded, true)
	out.set(strToU8('WEBPVP8L'), 8)
	view.setUint32(16, bytes.length, true)
	out.set(bytes, 20)
	return out
}

/**
 * @param {number[]} rotation - A unit quaternion, w x y z
 * @return {number[]} It as SOG version 3 has it, in three bytes
 */
function axisBytes([w, x, y, z]) {
	const sign = w < 0 ? -1 : 1
	const half = Math.acos(Math.min(1, Math.abs(w)))
	const length = half === 0 ? 0 : half / (Math.PI / 2) / Math.sin(half)
	return [x, y, z].map((v) => clampByte(128 + 127 * sign * v * length))
}

/**
 * @param {object[]} splats - The splats, for version 2 with an identity rotation
 * @param {object} [options] - How to write it
 * @param {2|3} [options.version] - The version of SOG, which keep rotation and opacity each their way
 * @return {Uint8Array} A bundled .sog file, degree 0
 */
export function sogFile(splats, { version = 2 } = {}) {
	const n = splats.length
	const width = Math.ceil(Math.sqrt(n) / 4) * 4
	const height = Math.ceil(n / width)
	const picture = (pixelOf) => {
		const rgba = new Uint8Array(width * height * 4)
		splats.forEach((s, i) => rgba.set(pixelOf(s), i * 4))
		return [losslessWebp(width, height, rgba), { level: 0 }]
	}
	// Positions: sign(x) × ln(|x| + 1), in 16 bits between the least and the most
	const logOf = (v) => Math.sign(v) * Math.log(Math.abs(v) + 1)
	const axes = [0, 1, 2].map((k) => splats.map((s) => logOf(s.position[k])))
	const mins = axes.map((axis) => Math.min(...axis))
	const maxs = axes.map((axis) => Math.max(...axis))
	const step = (s, k) => Math.round(65535 * (logOf(s.position[k]) - mins[k]) / (maxs[k] - mins[k]))
	// Scales and colours: places in lists of 256 values
	const codebook = (values) => {
		const distinct = [...new Set(values)].sort((a, b) => a - b)
		return Array.from({ length: 256 }, (_, i) => distinct[Math.min(i, distinct.length - 1)])
	}
	const scales = codebook(splats.map((s) => Math.log(s.scale)))
	const colours = codebook(splats.flatMap((s) => s.colour.map((c) => (c - 0.5) / SH_C0)))
	const meta = {
		version,
		count: n,
		antialias: false,
		means: { mins, maxs, files: ['means_l.webp', 'means_u.webp'] },
		scales: { codebook: scales, files: ['scales.webp'] },
		quats: { files: ['quats.webp'] },
		sh0: { codebook: colours, files: ['sh0.webp'] },
	}
	return zipSync({
		'means_l.webp': picture((s) => [0, 1, 2].map((k) => step(s, k) & 255).concat(255)),
		'means_u.webp': picture((s) => [0, 1, 2].map((k) => step(s, k) >> 8).concat(255)),
		'scales.webp': picture((s) => [...new Array(3).fill(scales.indexOf(Math.log(s.scale))), 255]),
		// Version 2: the largest part is w (252 + 0) and left out; the rest, x y z, are 0.
		// Version 3: the axis, as long as half the angle is of a quarter turn
		'quats.webp': picture((s) => (version === 2 ? [128, 128, 128, 252] : [...axisBytes(s.rotation), 255])),
		'sh0.webp': picture((s) => [...s.colour.map((c) => colours.indexOf((c - 0.5) / SH_C0)), version === 2 ? clampByte(s.opacity * 255) : clampByte(Math.sqrt(s.opacity) * 204)]),
		'meta.json': strToU8(JSON.stringify(meta)),
	}, { mtime: new Date(2026, 0, 1) })
}
