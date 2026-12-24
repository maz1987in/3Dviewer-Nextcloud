/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Arabic, Persian, Urdu and Hebrew as they are written: Arabic letters in the shape their
 * neighbours give them, and every line in the order it is seen from left to right.
 * dxf-viewer sets one glyph after another as the text is stored.
 *
 * The order follows Unicode's bidirectional algorithm (UAX #9), without its control
 * characters and paired brackets, which drawings don't have. The shapes are Unicode's own
 * characters for them (Arabic Presentation Forms), which DejaVu has.
 */

/** A letter of a script written from right to left. */
const RIGHT_TO_LEFT = /[\u0590-\u05FF\u0600-\u07BF\u0860-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/

/** The same letters already shaped, as some old programs store them, in the order they are seen. */
const SHAPED = /[\uFE70-\uFEFC]/
const UNSHAPED = /[\u0620-\u064A\u0671-\u06D3]/

/**
 * Each letter's forms: the first of its shaped characters, and how many it has. Four are
 * alone, final, initial, medial; two, alone and final, are of a letter that never joins the
 * one after it.
 */
const FORMS = new Map([
	[0x0621, 0xFE80, 1], [0x0622, 0xFE81, 2], [0x0623, 0xFE83, 2], [0x0624, 0xFE85, 2], [0x0625, 0xFE87, 2],
	[0x0626, 0xFE89, 4], [0x0627, 0xFE8D, 2], [0x0628, 0xFE8F, 4], [0x0629, 0xFE93, 2], [0x062A, 0xFE95, 4],
	[0x062B, 0xFE99, 4], [0x062C, 0xFE9D, 4], [0x062D, 0xFEA1, 4], [0x062E, 0xFEA5, 4], [0x062F, 0xFEA9, 2],
	[0x0630, 0xFEAB, 2], [0x0631, 0xFEAD, 2], [0x0632, 0xFEAF, 2], [0x0633, 0xFEB1, 4], [0x0634, 0xFEB5, 4],
	[0x0635, 0xFEB9, 4], [0x0636, 0xFEBD, 4], [0x0637, 0xFEC1, 4], [0x0638, 0xFEC5, 4], [0x0639, 0xFEC9, 4],
	[0x063A, 0xFECD, 4], [0x0641, 0xFED1, 4], [0x0642, 0xFED5, 4], [0x0643, 0xFED9, 4], [0x0644, 0xFEDD, 4],
	[0x0645, 0xFEE1, 4], [0x0646, 0xFEE5, 4], [0x0647, 0xFEE9, 4], [0x0648, 0xFEED, 2], [0x0649, 0xFEEF, 2],
	[0x064A, 0xFEF1, 4],
	// Persian and Urdu
	[0x0679, 0xFB66, 4], [0x067E, 0xFB56, 4], [0x0686, 0xFB7A, 4], [0x0688, 0xFB88, 2], [0x0691, 0xFB8C, 2],
	[0x0698, 0xFB8A, 2], [0x06A9, 0xFB8E, 4], [0x06AF, 0xFB92, 4], [0x06BA, 0xFB9E, 2], [0x06BE, 0xFBAA, 4],
	[0x06CC, 0xFBFC, 4],
].map(([letter, first, count]) => [String.fromCharCode(letter), { first, count }]))

/** Lam and the alef after it are one letter, alone or final. */
const LAM = '\u0644'
const LAM_ALEF = new Map([['\u0622', 0xFEF5], ['\u0623', 0xFEF7], ['\u0625', 0xFEF9], ['\u0627', 0xFEFB]])

/** Joins on both sides and has one shape: the stroke that lengthens a word, and its invisible kin. */
const JOINER = /[\u0640\u200D]/

/** Vowels and other marks over and under letters, which letters join across. */
const MARK = /[\u0300-\u036F\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/

/** Characters that only steer the shaping and the order, and draw nothing. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/

/** Brackets, each the mirror image of the other. */
const MIRRORED = new Map(['()', '[]', '{}', '<>', '\u00AB\u00BB', '\u2039\u203A', '\u2264\u2265'].flatMap(([a, b]) => [[a, b], [b, a]]))

/**
 * @param {string} text - Some text
 * @return {boolean} Whether any of it is written from right to left
 */
export const isRightToLeft = (text) => RIGHT_TO_LEFT.test(text)

/**
 * @typedef {object} Glyph
 * @property {string} char - The character to draw
 * @property {number} from - Which of the characters given it comes from
 */

/**
 * @param {string[]} chars - The characters of a line, in the order they are stored
 * @return {Glyph[]} Them, Arabic letters in the shape they have there
 */
function shape(chars) {
	const joinsAfter = (char) => JOINER.test(char ?? '') || FORMS.get(char)?.count === 4
	const joinsBefore = (char) => JOINER.test(char ?? '') || FORMS.get(char)?.count >= 2
	// The next letter this way, marks passed over
	const beside = (at, step) => {
		let i = at + step
		while (i >= 0 && i < chars.length && MARK.test(chars[i])) {
			i += step
		}
		return i
	}
	const glyphs = []
	const taken = new Set()
	chars.forEach((char, from) => {
		if (taken.has(from)) {
			return
		}
		const forms = FORMS.get(char)
		if (!forms) {
			glyphs.push({ char, from })
			return
		}
		const joined = forms.count > 1 && joinsAfter(chars[beside(from, -1)])
		const after = beside(from, 1)
		const alef = char === LAM ? LAM_ALEF.get(chars[after]) : undefined
		if (alef) {
			taken.add(after)
			glyphs.push({ char: String.fromCharCode(alef + (joined ? 1 : 0)), from })
			return
		}
		const joining = forms.count === 4 && joinsBefore(chars[after])
		glyphs.push({ char: String.fromCharCode(forms.first + (joining ? 2 : 0) + (joined ? 1 : 0)), from })
	})
	return glyphs
}

/**
 * @param {string} char - A character
 * @return {string} Its kind, by the names Unicode has for them: L and R strong, EN and AN
 *   numbers, ES, ET and CS what stands in numbers, NSM a mark, ON the rest
 */
function kindOf(char) {
	if (/[0-9\u06F0-\u06F9]/.test(char)) {
		return 'EN'
	}
	if (/[\u0660-\u0669\u066B\u066C]/.test(char)) {
		return 'AN'
	}
	if (MARK.test(char)) {
		return 'NSM'
	}
	if (RIGHT_TO_LEFT.test(char)) {
		return /[\u0590-\u05FF\uFB1D-\uFB4F]/.test(char) ? 'R' : 'AL'
	}
	if (/[+\-\u2212]/.test(char)) {
		return 'ES'
	}
	if (/[#$%\u00A2-\u00A5\u00B0\u00B1\u066A\u2030\u20A0-\u20CF]/.test(char)) {
		return 'ET'
	}
	if (/[,./:\u00A0]/.test(char)) {
		return 'CS'
	}
	return /\p{L}/u.test(char) ? 'L' : 'ON'
}

/**
 * @param {string[]} chars - The characters of a paragraph
 * @return {number} 1 when it runs from right to left, which its first letter says, else 0
 */
export function directionOf(chars) {
	const first = chars.map(kindOf).find((kind) => kind === 'L' || kind === 'R' || kind === 'AL')
	return first === 'R' || first === 'AL' ? 1 : 0
}

/**
 * How deep each character is in runs of the other direction: even from left to right, odd
 * from right to left (UAX #9's rules W1 to W7, N1, N2, I1, I2 and L1).
 *
 * @param {string[]} chars - The characters of a line
 * @param {number} base - Its paragraph's direction (`directionOf`)
 * @return {number[]} The level of each
 */
function levelsOf(chars, base) {
	const outside = base ? 'R' : 'L'
	const kinds = chars.map(kindOf)
	let strong = outside
	kinds.forEach((kind, i) => {
		if (kind === 'NSM') {
			kinds[i] = kinds[i - 1] ?? outside
		} else if (kind === 'EN' && strong === 'AL') {
			kinds[i] = 'AN'
		} else if (kind === 'L' || kind === 'R' || kind === 'AL') {
			strong = kind
		}
	})
	kinds.forEach((kind, i) => {
		const [before, after] = [kinds[i - 1], kinds[i + 1]]
		if (before === after && ((kind === 'ES' && before === 'EN') || (kind === 'CS' && (before === 'EN' || before === 'AN')))) {
			kinds[i] = before
		}
	})
	// Give each run of kinds that `is` picks what `becomes` says, by what is on its sides
	const settle = (is, becomes) => {
		for (let i = 0; i < kinds.length; i++) {
			if (!is(kinds[i])) {
				continue
			}
			let end = i
			while (end < kinds.length && is(kinds[end])) {
				end++
			}
			kinds.fill(becomes(kinds[i - 1], kinds[end]), i, end)
			i = end - 1
		}
	}
	settle((kind) => kind === 'ET', (before, after) => (before === 'EN' || after === 'EN' ? 'EN' : 'ON'))
	strong = outside
	kinds.forEach((kind, i) => {
		if (kind === 'AL') {
			kinds[i] = strong = 'R'
		} else if (kind === 'L' || kind === 'R') {
			strong = kind
		} else if (kind === 'EN' && strong === 'L') {
			kinds[i] = 'L'
		}
	})
	// Between letters of one direction, what has none goes with them; numbers count as R
	const side = (kind) => (kind === undefined ? outside : kind === 'L' ? 'L' : 'R')
	settle((kind) => kind === 'ON' || kind === 'ES' || kind === 'CS', (before, after) => (side(before) === side(after) ? side(before) : outside))
	const levels = kinds.map((kind) => {
		if (base) {
			return kind === 'R' ? 1 : 2
		}
		return kind === 'L' ? 0 : kind === 'R' ? 1 : 2
	})
	for (let i = chars.length - 1; i >= 0 && /\s/.test(chars[i]); i--) {
		levels[i] = base
	}
	return levels
}

/**
 * A line as it is seen.
 *
 * @param {string[]} chars - Its characters, in the order they are stored
 * @param {number} [base] - Its paragraph's direction (`directionOf`), its own unless given
 * @return {Glyph[]} What to draw, from left to right
 */
export function asSeen(chars, base = directionOf(chars)) {
	const text = chars.join('')
	if (!isRightToLeft(text) || (SHAPED.test(text) && !UNSHAPED.test(text))) {
		return chars.map((char, from) => ({ char, from }))
	}
	const glyphs = shape(chars).filter(({ char }) => !INVISIBLE.test(char))
	const levels = levelsOf(glyphs.map(({ char }) => char), base)
	const order = glyphs.map((glyph, i) => ({
		...glyph,
		char: levels[i] % 2 ? MIRRORED.get(glyph.char) ?? glyph.char : glyph.char,
		level: levels[i],
	}))
	for (let level = Math.max(...levels, 0); level > 0; level--) {
		for (let i = 0; i < order.length; i++) {
			let end = i
			while (end < order.length && order[end].level >= level) {
				end++
			}
			if (end > i) {
				order.splice(i, end - i, ...order.slice(i, end).reverse())
				i = end
			}
		}
	}
	return order.map(({ char, from }) => ({ char, from }))
}

/**
 * @param {string} text - A line of text, as it is stored
 * @return {string} The characters to draw one after another from left to right
 */
export const lineAsSeen = (text) => (isRightToLeft(text) ? asSeen([...text]).map(({ char }) => char).join('') : text)
