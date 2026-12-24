/**
 * The three columns after a text scan's position. Nothing names them: they may be a colour
 * in 0–255 or 0–1, or the point's normal, which MeshLab and others write there. The first
 * rows don't always tell (a flat floor's normals are all `0 0 1`, points outside the photos
 * all black), so they are judged as the file is read, over all of it.
 */

/** Past 1 by more than a float's rounding. */
const ABOVE_ONE = 1.01
/** Below 0 by more than a colour conversion's overshoot. */
const BELOW_ZERO = -0.05
/** How far a unit normal's squared length may be from 1, written with few decimals. */
const UNIT_TOLERANCE = 0.01

const byte = (v) => Math.min(255, Math.max(0, Math.round(v)))

/**
 * @param {number} at - The first of the three columns
 * @param {number} firstScale - What the first rows say turns a value into 0–255: 255 or 1
 * @param {import('../pointSink.js').PointSink} sink - Where the points go; told when the
 *   scale turns out to be another
 * @return {{read: function(number[]): number[], areNormals: function(): boolean}} `read`
 *   gives a row's red, green and blue; `areNormals`, once every row is read, whether they
 *   were normals after all
 */
export function colourColumns(at, firstScale, sink) {
	let scale = firstScale
	let max = -Infinity
	let min = Infinity
	let fractions = false
	let unitLength = true

	const read = (row) => {
		const [r, g, b] = [row[at], row[at + 1], row[at + 2]]
		max = Math.max(max, r, g, b)
		min = Math.min(min, r, g, b)
		// As long as every value was 0 or 1, 255 was a guess
		if (scale !== 1 && !fractions && max > ABOVE_ONE) {
			scale = 1
			sink.rescale('colors', 255)
		}
		fractions ||= r % 1 !== 0 || g % 1 !== 0 || b % 1 !== 0
		unitLength &&= Math.abs(r * r + g * g + b * b - 1) <= UNIT_TOLERANCE
		return [byte(r * scale), byte(g * scale), byte(b * scale)]
	}

	// Whole numbers of length 1 are as likely the plain red, green and blue of a labelled scan
	const areNormals = () => max <= ABOVE_ONE && (min < BELOW_ZERO || (unitLength && fractions))

	return { read, areNormals }
}
