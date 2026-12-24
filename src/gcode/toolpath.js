/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Reads G-code text into the moves it prints (or cuts), layer by layer.
 *
 * What decides whether a move is drawn is whether it lays down material, so extrusion has
 * to be followed the way a printer does: `M83` makes every E a length of its own rather
 * than a running total (the default of PrusaSlicer, OrcaSlicer and Bambu Studio), and
 * `G92 E0` starts the total again. A file without any extrusion (CNC, laser) draws its
 * feed moves, and neither kind draws its rapids.
 *
 * Plain module, no DOM and no three: the loader that calls it also runs in the thumbnail
 * worker.
 */

import { featureOf } from './features.js'
import { isLayerMark, layersOf } from './layers.js'

// The farthest a chord of a drawn arc strays from the arc, in millimetres
const ARC_TOLERANCE = 0.02
// Chords for a whole circle at most, however large it is
const MAX_ARC_CHORDS = 180
const INCH = 25.4
// Heights closer than this are one layer; slicers write Z to 3 decimals at most
const SAME_HEIGHT = 1e-4
// A shorter travel than this is rounding, not a move
const EPSILON = 1e-9

const CHAR_0 = 48
const CHAR_9 = 57
const CHAR_A = 65
const CHAR_Z = 90
const CHAR_DOT = 46
const CHAR_MINUS = 45
const CHAR_PLUS = 43
const CHAR_SPACE = 32
const CHAR_TAB = 9
const CHAR_CR = 13
const CHAR_PERCENT = 37
const CHAR_PAREN = 40
const CHAR_SEMICOLON = 59
const CHAR_STAR = 42

const AXIS_X = 0
const AXIS_Y = 1
const AXIS_Z = 2

// The plane an arc is in: its two axes, the axis it may climb along, and the words that
// give its centre (I, J and K are 0, 1 and 2, like the axes they go with)
const PLANES = {
	17: [AXIS_X, AXIS_Y, AXIS_Z],
	18: [AXIS_Z, AXIS_X, AXIS_Y],
	19: [AXIS_Y, AXIS_Z, AXIS_X],
}

/**
 * The words of one line: letters with their numbers. Comments and checksums are left out.
 *
 * Written by hand rather than with patterns, as a file has millions of lines: each
 * character is looked at once. The result is reused from one line to the next.
 *
 * @return {{ read: function(string, number, number): number, letters: number[], values: number[] }}
 *   `read` takes the text and the line's start and end, and returns how many words it has:
 *   0 for a line that is not G-code (a comment, a firmware macro)
 */
function wordReader() {
	const letters = []
	const values = []

	const read = (text, start, end) => {
		let count = 0
		let i = start
		while (i < end) {
			let code = text.charCodeAt(i)
			if (code === CHAR_SPACE || code === CHAR_TAB || code === CHAR_CR || code === CHAR_PERCENT) {
				i++
				continue
			}
			if (code === CHAR_SEMICOLON || code === CHAR_STAR) {
				break
			}
			if (code === CHAR_PAREN) {
				const close = text.indexOf(')', i)
				if (close === -1 || close >= end) {
					break
				}
				i = close + 1
				continue
			}
			if (code >= 97 && code <= 122) {
				code -= 32
			}
			if (code < CHAR_A || code > CHAR_Z) {
				// Not a word; a line may carry a stray character, but not start with one
				if (count === 0) {
					return 0
				}
				i++
				continue
			}

			const from = ++i
			let digits = 0
			let next = text.charCodeAt(i)
			if (next === CHAR_MINUS || next === CHAR_PLUS) {
				i++
			}
			while (i < end) {
				next = text.charCodeAt(i)
				if (next >= CHAR_0 && next <= CHAR_9) {
					digits++
				} else if (next !== CHAR_DOT) {
					break
				}
				i++
			}
			if (digits === 0 && count === 0) {
				// `EXCLUDE_OBJECT_START NAME=…` and other macros begin with a name
				return 0
			}
			letters[count] = code
			values[count] = digits === 0 ? NaN : Number.parseFloat(text.slice(from, i))
			count++
		}
		return count
	}

	return { read, letters, values }
}

/**
 * @typedef {object} ToolpathLayer
 * @property {number|null} z - The height the layer is at, in the file's millimetres; null for
 *   a batch of cutting moves at every height (layers.js)
 * @property {number[]} positions - Start and end points of its moves, three numbers each, Y up
 * @property {number[]} kinds - What each move is for, a place in FEATURES (features.js)
 */

/**
 * @param {string} text - The G-code
 * @param {boolean} extrudingOnly - Draw the moves that extrude, or every feed move
 * @return {{ layers: ToolpathLayer[], extrudes: boolean, named: boolean }} The layers,
 *   whether any line gives an extrusion, and whether the file says what its moves are for
 */
function readMoves(text, extrudingOnly) {
	const runs = []
	const words = wordReader()
	const { letters, values } = words

	// Where the head is, and the offset G92 put between that and the file's own numbers
	const at = [0, 0, 0]
	const origin = [0, 0, 0]
	let extruded = 0
	let motion = -1 // the G0–G3 in force: CNC code repeats it without writing it
	let scale = 1
	let relative = false // G91
	let relativeE = false // M83
	let plane = PLANES[17]
	let extrudes = false

	let z = null
	let mark = 0
	let positions = []
	let kinds = []
	let kind = 0
	let named = false

	const closeRun = () => {
		if (positions.length > 0) {
			runs.push({ z, mark, positions, kinds })
			positions = []
			kinds = []
		}
	}

	// Y up, as the scene is
	const draw = (x1, y1, z1, x2, y2, z2) => {
		positions.push(x1, z1, -y1, x2, z2, -y2)
		kinds.push(kind)
	}

	const drawArc = (from, to, clockwise, offsets, radius) => {
		const [a, b, climb] = plane
		let ca
		let cb
		if (offsets[a] !== undefined || offsets[b] !== undefined) {
			ca = from[a] + (offsets[a] ?? 0)
			cb = from[b] + (offsets[b] ?? 0)
		} else if (radius) {
			// The centre is on the chord's perpendicular bisector; R below 0 is the long way round
			const da = to[a] - from[a]
			const db = to[b] - from[b]
			const chord = Math.hypot(da, db)
			if (chord < EPSILON) {
				return false
			}
			const half = chord / 2
			const height = Math.sqrt(Math.max(0, radius * radius - half * half))
			const side = (clockwise ? 1 : -1) * (radius < 0 ? -1 : 1)
			ca = (from[a] + to[a]) / 2 + side * height * (db / chord)
			cb = (from[b] + to[b]) / 2 - side * height * (da / chord)
		} else {
			return false
		}

		const r = Math.hypot(from[a] - ca, from[b] - cb)
		if (!(r > EPSILON) || !Number.isFinite(r)) {
			return false
		}
		const start = Math.atan2(from[b] - cb, from[a] - ca)
		let sweep = Math.atan2(to[b] - cb, to[a] - ca) - start
		if (clockwise) {
			while (sweep >= -EPSILON) sweep -= 2 * Math.PI
		} else {
			while (sweep <= EPSILON) sweep += 2 * Math.PI
		}

		const step = Math.max(2 * Math.acos(Math.max(0, 1 - ARC_TOLERANCE / r)), 2 * Math.PI / MAX_ARC_CHORDS)
		const chords = Math.max(1, Math.ceil(Math.abs(sweep) / step))
		const last = [...from]
		const next = [...from]
		for (let n = 1; n <= chords; n++) {
			if (n === chords) {
				// The end as the file gives it, so the next move starts where this one stops
				next[a] = to[a]
				next[b] = to[b]
				next[climb] = to[climb]
			} else {
				const angle = start + sweep * n / chords
				next[a] = ca + r * Math.cos(angle)
				next[b] = cb + r * Math.sin(angle)
				next[climb] = from[climb] + (to[climb] - from[climb]) * n / chords
			}
			draw(last[0], last[1], last[2], next[0], next[1], next[2])
			last[0] = next[0]
			last[1] = next[1]
			last[2] = next[2]
		}
		return true
	}

	let lineStart = 0
	while (lineStart < text.length) {
		let lineEnd = text.indexOf('\n', lineStart)
		if (lineEnd === -1) {
			lineEnd = text.length
		}
		if (text.charCodeAt(lineStart) === CHAR_SEMICOLON) {
			const comment = text.slice(lineStart, Math.min(lineEnd, lineStart + 80))
			const feature = featureOf(comment)
			if (feature !== null) {
				kind = feature
				named = true
			} else if (isLayerMark(comment)) {
				closeRun()
				z = null
				mark++
			}
			lineStart = lineEnd + 1
			continue
		}
		const count = words.read(text, lineStart, lineEnd)
		lineStart = lineEnd + 1
		if (count === 0) {
			continue
		}

		const target = [undefined, undefined, undefined]
		const offsets = [undefined, undefined, undefined]
		let e
		let radius
		let moves = false
		let setsPosition = false
		let homes = false
		let other = false

		for (let w = 0; w < count; w++) {
			const value = values[w]
			switch (letters[w]) {
			case 71: // G
				// A subcode (G92.1, G91.1) is another command than the one it looks like
				if (value === 0 || value === 1 || value === 2 || value === 3) {
					motion = value
				} else if (value === 17 || value === 18 || value === 19) {
					plane = PLANES[value]
				} else if (value === 20) {
					scale = INCH
				} else if (value === 21) {
					scale = 1
				} else if (value === 90) {
					relative = false
				} else if (value === 91) {
					relative = true
				} else if (value === 92) {
					setsPosition = true
				} else if (value === 28) {
					homes = true
				} else if (value >= 80 && value < 90) {
					// Canned drilling cycles, which are not drawn, end the motion in force
					motion = -1
					other = true
				} else if (!Number.isInteger(value) || (value > 3 && value < 17) || (value > 21 && value < 40)) {
					// Dwells, retractions, probing: their X, Y and P are settings, not a place to go to
					other = true
				}
				break
			case 77: // M
				if (value === 82) {
					relativeE = false
				} else if (value === 83) {
					relativeE = true
				} else if (w === 0) {
					// An M command's letters are its own settings
					other = true
				}
				break
			case 84: // T
				if (w === 0) {
					other = true
				}
				break
			case 88: target[AXIS_X] = value; moves = true; break
			case 89: target[AXIS_Y] = value; moves = true; break
			case 90: target[AXIS_Z] = value; moves = true; break
			case 69: e = value; break
			case 73: offsets[0] = value * scale; moves = true; break
			case 74: offsets[1] = value * scale; moves = true; break
			case 75: offsets[2] = value * scale; moves = true; break
			case 82: radius = value * scale; break
			default:
			}
		}

		if (other) {
			continue
		}
		if (homes) {
			// `G28 X Y` homes those axes, `G28` all of them
			const all = target.every((value) => value === undefined)
			for (let axis = 0; axis < 3; axis++) {
				if (all || target[axis] !== undefined) {
					at[axis] = 0
					origin[axis] = 0
				}
			}
			continue
		}
		if (setsPosition) {
			if (e !== undefined && !Number.isNaN(e)) {
				extruded = e
			}
			for (let axis = 0; axis < 3; axis++) {
				if (target[axis] !== undefined && !Number.isNaN(target[axis])) {
					origin[axis] = at[axis] - target[axis] * scale
				}
			}
			continue
		}
		if (motion === -1) {
			continue
		}

		let extrusion = 0
		if (e !== undefined && !Number.isNaN(e)) {
			extrudes = true
			if (relative || relativeE) {
				extrusion = e
			} else {
				extrusion = e - extruded
				extruded = e
			}
		}
		if (!moves) {
			continue
		}

		const to = [at[0], at[1], at[2]]
		for (let axis = 0; axis < 3; axis++) {
			const value = target[axis]
			if (value !== undefined && !Number.isNaN(value)) {
				to[axis] = relative ? at[axis] + value * scale : value * scale + origin[axis]
			}
		}

		if (extrudingOnly ? extrusion > 0 : motion !== 0) {
			// Only a drawn move starts a run. The head also lifts to travel and comes back down
			// (a Z-hop), tens of thousands of times in a large print, and a layer is an object to
			// draw: one for each hop brought the viewer down to 8 frames a second.
			if (z === null || Math.abs(to[2] - z) > SAME_HEIGHT) {
				closeRun()
				z = to[2]
			}
			const arc = motion >= 2 && drawArc(at, to, motion === 2, offsets, radius)
			if (!arc && (to[0] !== at[0] || to[1] !== at[1] || to[2] !== at[2])) {
				draw(at[0], at[1], at[2], to[0], to[1], to[2])
			}
		}
		at[0] = to[0]
		at[1] = to[1]
		at[2] = to[2]
	}
	closeRun()

	return { layers: layersOf(runs, extrudingOnly), extrudes, named }
}

/**
 * The moves a G-code file draws, a layer for each height in the order they are printed, or
 * as the slicer marks them (layers.js). A height printed again after another, as in objects
 * printed one by one, is a layer again.
 *
 * @param {string} text - The G-code
 * @return {{ layers: ToolpathLayer[], extrudes: boolean, named: boolean }} The layers,
 *   whether the file extrudes, as a printer's does and a mill's or a laser's does not, and
 *   whether it says what its moves are for
 */
export function readToolpath(text) {
	const printed = readMoves(text, true)
	// No extrusion, or none on the move: a mill, a laser or a pen plotter
	return printed.layers.length > 0 ? { ...printed, extrudes: true } : { ...readMoves(text, false), extrudes: false }
}
