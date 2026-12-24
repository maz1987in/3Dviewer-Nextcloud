/**
 * XYZ: a point per line of text, as x y z, then r g b (0–255, or 0–1) or an intensity.
 * Separators are whatever the exporter chose: spaces, tabs, commas or semicolons; with
 * another separator between the numbers, a comma may be their decimal point. Lines that
 * aren't numbers (a count, a column header, # comments) are skipped. Three columns after
 * the position may also be a normal, which is no colour (xyzColours.js).
 *
 * The same extension is a chemistry format: an atom count, a comment, then `C 0.1 0.2 0.3`
 * per atom. Such a file is refused as not a scan rather than drawn as a few dots.
 *
 * Text has no point count up front, so the sink thins by reservoir past the budget.
 */
import { checkLineLength, readWindows } from '../blobReader.js'
import { PointSink } from '../pointSink.js'
import { NotAScanError, ScanError } from '../scanFormats.js'
import { colourColumns } from './xyzColours.js'

const SEPARATORS = /[\s,;]+/
/** Those of a file whose commas are decimal points. */
const NOT_COMMAS = /[\s;]+/
/** A whole number, or one with a decimal comma. */
const DECIMAL_COMMA = /^[+-]?\d+(?:,\d+)?(?:[eE][+-]?\d+)?$/
/** Lines looked at to decide the columns. */
const SNIFF_LINES = 50

/**
 * @param {string} line - One line
 * @param {boolean} [decimalCommas] - Whether its commas are decimal points
 * @return {?number[]} Its numbers, or null when any token isn't one
 */
function numbers(line, decimalCommas = false) {
	const trimmed = line.trim()
	if (trimmed === '' || trimmed[0] === '#' || trimmed[0] === '/') {
		return null
	}
	const tokens = decimalCommas ? trimmed.replaceAll(',', '.').split(NOT_COMMAS) : trimmed.split(SEPARATORS)
	const values = new Array(tokens.length)
	for (let i = 0; i < tokens.length; i++) {
		const v = Number(tokens[i])
		if (tokens[i] === '' || !Number.isFinite(v)) {
			return null
		}
		values[i] = v
	}
	return values
}

/**
 * Whether a file's commas are decimal points: something else parts the numbers, and no
 * number has two. `1, 2, 3` and `1,2,3 200,100,50` have commas as separators.
 *
 * @param {string[]} lines - Numeric lines from the start of the file
 * @return {boolean} Whether they are
 */
function hasDecimalCommas(lines) {
	return lines.some((line) => line.includes(',')) && lines.every((line) => {
		const groups = line.trim().split(NOT_COMMAS)
		return groups.length >= 3 && groups.every((group) => DECIMAL_COMMA.test(group))
	})
}

/**
 * A chemistry file: a lone integer, a free comment line, then atoms, each an element
 * symbol and three numbers.
 *
 * @param {string[]} lines - The file's first lines
 * @return {boolean} Whether it is one
 */
function isChemistry(lines) {
	if (lines.length < 3 || !/^\s*\d+\s*$/.test(lines[0])) {
		return false
	}
	const atom = lines[2].trim().split(SEPARATORS)
	return atom.length >= 4 && /^[A-Za-z]{1,3}$/.test(atom[0]) && atom.slice(1, 4).every((v) => Number.isFinite(Number(v)))
}

/**
 * How to read each line, from the first numeric ones: the most common column count wins.
 *
 * @param {number[][]} rows - Numeric lines from the start of the file
 * @return {{columns: number, colorAt: ?number, colorScale: number, intensity: boolean, intensityScale: number}} The layout;
 *   `colorAt` is the column of the red
 */
function layoutOf(rows) {
	const counts = new Map()
	for (const row of rows) {
		counts.set(row.length, (counts.get(row.length) ?? 0) + 1)
	}
	const columns = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]
	if (columns < 3) {
		throw new ScanError('its lines have fewer than three numbers')
	}
	const same = rows.filter((row) => row.length === columns)
	// Seven columns are x y z r g b intensity, or a scanner's x y z intensity r g b, whose
	// intensity is seldom a value a colour or a normal can have (-2048 to 2047)
	const intensityFirst = columns === 7 && same.some((row) => row[3] < -1.01 || row[3] > 255)
	const colorAt = columns >= 6 ? 3 + Number(intensityFirst) : null
	const intensity = columns === 4 || columns === 5
	const maxOf = (from, to) => Math.max(...same.flatMap((row) => row.slice(from, to)))
	return {
		columns,
		colorAt,
		// 0–1 floats when every colour seen is
		colorScale: colorAt !== null && maxOf(colorAt, colorAt + 3) <= 1 ? 255 : 1,
		intensity,
		intensityScale: intensity && maxOf(3, 4) <= 1 ? 65535 : 1,
	}
}

const clamp = (v, max) => Math.min(max, Math.max(0, Math.round(v)))
const NO_COLOUR = [0, 0, 0]

/**
 * @param {Blob} blob - The file
 * @param {object} options - How to read it
 * @param {number} options.budget - Points kept at most
 * @param {function(number): void} [options.onProgress] - Told the fraction read
 * @param {AbortSignal} [options.signal] - Stops the read
 * @param {number} [options.windowBytes] - Bytes decoded at a time
 * @return {Promise<{sink: object, unit: null, format: string}>} The points
 */
export async function read(blob, { budget, onProgress = () => {}, signal, windowBytes = 8 * 1024 ** 2 }) {
	const decoder = new TextDecoder()
	let rest = ''
	let sink = null
	let layout = null
	const head = []
	let decimalCommas = false
	let colours = null
	// Whether every intensity so far is 0 or 1, which says nothing of their scale
	let intensityUnsure = false
	const pending = []

	const addRow = (row) => {
		const [r, g, b] = colours ? colours.read(row) : NO_COLOUR
		if (intensityUnsure && row[3] !== 0 && row[3] !== 1) {
			intensityUnsure = false
			if (row[3] > 1) {
				layout.intensityScale = 1
				sink.rescale('intensity', 65535)
			}
		}
		const i = layout.intensity ? clamp(row[3] * layout.intensityScale, 65535) : 0
		sink.add(row[0], row[1], row[2], r, g, b, i)
	}
	const start = () => {
		if (isChemistry(head)) {
			throw new NotAScanError()
		}
		decimalCommas = hasDecimalCommas(pending)
		const rows = pending.map((text) => numbers(text, decimalCommas))
		layout = layoutOf(rows)
		sink = new PointSink({ budget, attributes: { color: layout.colorAt !== null, intensity: layout.intensity } })
		colours = layout.colorAt === null ? null : colourColumns(layout.colorAt, layout.colorScale, sink)
		intensityUnsure = layout.intensity && layout.intensityScale !== 1
		for (const row of rows) {
			if (row.length >= layout.columns) {
				addRow(row)
			}
		}
		pending.length = 0
	}
	const line = (text) => {
		if (head.length < 3 && text.trim() !== '') {
			head.push(text)
		}
		const row = numbers(text, decimalCommas)
		// A lone integer is a count header, not a point
		if (row === null || row.length < 3) {
			return
		}
		if (layout === null) {
			pending.push(text)
			if (pending.length >= SNIFF_LINES) {
				start()
			}
		} else if (row.length >= layout.columns) {
			addRow(row)
		}
	}

	for await (const { offset, bytes } of readWindows(blob, { windowBytes, signal })) {
		const text = rest + decoder.decode(bytes, { stream: true })
		const lines = text.split('\n')
		rest = lines.pop()
		checkLineLength(rest)
		for (const text of lines) {
			line(text)
		}
		onProgress(Math.min(1, (offset + bytes.length) / blob.size))
	}
	line(rest + decoder.decode())
	if (layout === null) {
		if (pending.length === 0) {
			if (isChemistry(head)) {
				throw new NotAScanError()
			}
			throw new ScanError('it has no points')
		}
		start()
	}
	if (colours?.areNormals()) {
		sink.colors = undefined
	}
	if (blob.size === 0) {
		onProgress(1)
	}
	return { sink: sink.finish(), unit: null, format: 'xyz' }
}
