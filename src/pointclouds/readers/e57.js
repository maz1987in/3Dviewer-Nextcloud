/**
 * E57 (ASTM E2807), the open format terrestrial laser scanners write: pages with
 * checksums (e57/pages.js), an XML description of the scans (e57/xml.js), and for each
 * scan a binary section of packets whose fields are bit-packed (e57/bitpack.js). Each
 * scan is placed by its pose and all of them go into one cloud. E57 coordinates are in
 * metres by the standard.
 *
 * A scan stores its points in Cartesian coordinates or in spherical ones (a range, an
 * azimuth from x towards y and an elevation up from the xy-plane, in radians), which are
 * turned into the scanner's x, y and z before the pose places them; a scan with both is read
 * as Cartesian. Points without a valid position (an invalid state other than 0: a direction
 * with no range, or nothing measured) are left out.
 * The e57 Rust crate (MIT) was the reference for reading the sections and packets.
 */
import { FieldReader } from '../e57/bitpack.js'
import { LogicalStream, e57Header } from '../e57/pages.js'
import { e57Scans } from '../e57/xml.js'
import { PointSink } from '../pointSink.js'
import { ScanError, abortError } from '../scanFormats.js'

const XML_MAX_BYTES = 64 * 1024 ** 2
/** The most one field may hold while waiting for the others to complete a record. */
const FIELD_BUFFER_MAX_BYTES = 1024 ** 2
const DATA_PACKET = 1
const INDEX_PACKET = 0
const EMPTY_PACKET = 2
/** The colour of points whose scan has none, beside scans that do: a grey, not a dark surface. */
const NO_COLOUR = [158, 158, 158]

/**
 * @param {number[]} q - A unit quaternion, w x y z
 * @param {number[]} v - A point
 * @param {number[]} t - A translation
 * @return {number[]} q v q* + t
 */
function place([w, x, y, z], [px, py, pz], [tx, ty, tz]) {
	// t = 2 (q × v); v' = v + w t + q × t
	const cx = 2 * (y * pz - z * py)
	const cy = 2 * (z * px - x * pz)
	const cz = 2 * (x * py - y * px)
	return [
		px + w * cx + (y * cz - z * cy) + tx,
		py + w * cy + (z * cx - x * cz) + ty,
		pz + w * cz + (x * cy - y * cx) + tz,
	]
}

/**
 * @param {number} range - How far from the scanner
 * @param {number} azimuth - From x towards y, in radians
 * @param {number} elevation - Up from the xy-plane, in radians
 * @return {number[]} The scanner's x, y and z
 */
function cartesianOf(range, azimuth, elevation) {
	const across = range * Math.cos(elevation)
	return [across * Math.cos(azimuth), across * Math.sin(azimuth), range * Math.sin(elevation)]
}

/** The ways a scan stores its points: their fields, its invalid state, and how to read them. */
const KINDS = [
	{ position: ['cartesianX', 'cartesianY', 'cartesianZ'], invalid: 'cartesianInvalidState', toCartesian: (x, y, z) => [x, y, z] },
	{ position: ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'], invalid: 'sphericalInvalidState', toCartesian: cartesianOf },
]

const unit = (v, { min, max }) => (max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0)

/**
 * @param {Blob} blob - The file
 * @param {object} options - How to read it
 * @param {number} options.budget - Points kept at most
 * @param {function(number): void} [options.onProgress] - Told the fraction read
 * @param {AbortSignal} [options.signal] - Stops the read
 * @return {Promise<{sink: object, unit: string, format: string}>} The points
 */
export async function read(blob, { budget, onProgress = () => {}, signal }) {
	const header = await e57Header(blob)
	if (header.xmlLength > XML_MAX_BYTES) {
		throw new ScanError('its XML is too large')
	}
	const xml = await new LogicalStream(blob, header.xmlOffset, header.pageSize).read(header.xmlLength)
	const held = e57Scans(new TextDecoder().decode(xml))
	if (!held.length) {
		throw new ScanError('it holds no scans')
	}
	// A station that measured nothing may not even describe its points
	const scans = held.filter((scan) => scan.recordCount !== 0)
	for (const scan of scans) {
		const names = new Set(scan.fields.map((f) => f.name))
		scan.kind = KINDS.find(({ position }) => position.every((n) => names.has(n)))
		if (!scan.kind) {
			throw new ScanError('a scan has no x, y and z')
		}
		scan.attributes = { color: ['colorRed', 'colorGreen', 'colorBlue'].every((n) => names.has(n)), intensity: names.has('intensity') }
	}
	const attributes = { color: scans.some((scan) => scan.attributes.color), intensity: scans.some((scan) => scan.attributes.intensity) }
	const total = scans.reduce((n, scan) => n + scan.recordCount, 0)
	// Records a scan marks invalid (a direction with no range: the sky, often half a scan)
	// hold no point, so the record count is only an upper bound, and thinning by it would
	// keep a share of the budget for points that never come
	const maybeEmpty = scans.some((scan) => scan.fields.some((f) => f.name === scan.kind.invalid))
	const sink = new PointSink({ ...(maybeEmpty ? { atMost: total } : { total }), budget, attributes })

	let done = 0
	for (const scan of scans) {
		await readScan(blob, header, scan, sink, signal)
		done += scan.recordCount
		onProgress(total ? done / total : 1)
	}
	return { sink: sink.finish(), unit: 'm', format: 'e57' }
}

/**
 * One scan's binary section, packet by packet, into the sink.
 *
 * @param {Blob} blob - The file
 * @param {object} header - From e57Header
 * @param {object} scan - From e57Scans
 * @param {PointSink} sink - Where the points go
 * @param {AbortSignal} [signal] - Stops the read between packets
 */
async function readScan(blob, header, scan, sink, signal) {
	const stream = new LogicalStream(blob, scan.fileOffset, header.pageSize)
	const section = new DataView((await stream.read(32)).slice().buffer)
	if (section.getUint8(0) !== 1) {
		throw new ScanError('a scan\'s binary section is missing')
	}
	const sectionLength = Number(section.getBigUint64(8, true))
	const dataAt = Number(section.getBigUint64(16, true))
	const data = new LogicalStream(blob, dataAt, header.pageSize)
	// How far the section's packets run, counted from where they start
	const packetsLength = sectionLength - 32 - (logicalOf(dataAt, header.pageSize) - logicalOf(scan.fileOffset, header.pageSize) - 32)

	const readers = scan.fields.map((f) => new FieldReader(f))
	// Checked before reading: the XML can claim any number of records
	const bitsPerRecord = readers.reduce((n, r) => n + r.bits, 0)
	if (bitsPerRecord === 0) {
		throw new ScanError('its records take no space, so there is nothing to read')
	}
	if (scan.recordCount > Math.ceil((sectionLength * 8) / bitsPerRecord)) {
		throw new ScanError('a scan claims more points than it holds')
	}
	const at = (name) => scan.fields.findIndex((f) => f.name === name)
	const { position, toCartesian } = scan.kind
	const [first, second, third] = position.map(at)
	const rgb = ['colorRed', 'colorGreen', 'colorBlue'].map(at)
	const intensity = at('intensity')
	const invalid = at(scan.kind.invalid)

	let emitted = 0
	while (emitted < scan.recordCount && data.consumed < packetsLength) {
		if (signal?.aborted) {
			throw abortError()
		}
		const head = new DataView((await data.read(4)).slice().buffer)
		const length = head.getUint16(2, true) + 1
		if (length < 4) {
			throw new ScanError('a packet is damaged')
		}
		const body = (await data.read(length - 4)).slice()
		const type = head.getUint8(0)
		if (type === INDEX_PACKET || type === EMPTY_PACKET) {
			continue
		}
		if (type !== DATA_PACKET) {
			throw new ScanError('a packet is of a kind E57 doesn\'t have')
		}
		const view = new DataView(body.buffer)
		const streams = view.getUint16(0, true)
		if (streams !== readers.length) {
			throw new ScanError('a packet holds a different number of fields from its scan')
		}
		let offset = 2 + streams * 2
		for (let s = 0; s < streams; s++) {
			const size = view.getUint16(2 + s * 2, true)
			readers[s].push(body.subarray(offset, offset + size))
			offset += size
		}
		// Every whole record the packets so far hold
		let ready = Math.min(scan.recordCount - emitted, ...readers.map((r) => r.available()))
		// A field that never catches up would have every other held, whole
		if (ready === 0 && readers.some((r) => r.buffered() > FIELD_BUFFER_MAX_BYTES)) {
			throw new ScanError('a scan\'s fields don\'t line up into points')
		}
		for (; ready > 0; ready--, emitted++) {
			if ((emitted & 0xffff) === 0 && signal?.aborted) {
				throw abortError()
			}
			const values = readers.map((r) => r.next())
			if (invalid >= 0 && values[invalid] !== 0) {
				continue
			}
			const [x, y, z] = place(scan.rotation, toCartesian(values[first], values[second], values[third]), scan.translation)
			const [r, g, b] = scan.attributes.color ? rgb.map((i, c) => Math.round(unit(values[i], scan.color[c]) * 255)) : NO_COLOUR
			sink.add(x, y, z, r, g, b, scan.attributes.intensity ? Math.round(unit(values[intensity], scan.intensity) * 65535) : 0)
		}
	}
}

/**
 * @param {number} physical - An offset into the pages
 * @param {number} pageSize - From e57Header
 * @return {number} The same place in the logical stream
 */
function logicalOf(physical, pageSize) {
	return Math.floor(physical / pageSize) * (pageSize - 4) + (physical % pageSize)
}
