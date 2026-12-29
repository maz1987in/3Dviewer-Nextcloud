/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Colours of a drawing that can be seen on the background they are drawn on. CAD programs
 * draw on black or on white: "white" (colour 7) means whichever of the two the background
 * is not, and yellow is picked on the one and lost on the other. Here the background is the
 * viewer's theme, or whatever is behind a thumbnail.
 */

import { Color } from 'three'

/** The colour of a mask: that of what is behind the drawing. No colour in a file has more than 24 bits. */
export const BACKGROUND = 0x1000000

/** Black and white: the colour of plain lines, which is whichever the background is not. */
const PLAIN = new Set([0x000000, 0xffffff])

/** Least contrast with the background (WCAG's ratio, 1 to 21). */
const MIN_CONTRAST = 2.2

/** Luminances of the pages a thumbnail is shown on: Nextcloud's dark theme and white. */
const UNKNOWN_BACKGROUNDS = [0.009, 1]

/**
 * @param {Color} color - A colour
 * @return {number} Its relative luminance, 0 to 1. Three keeps a Color's channels linear
 */
export const luminanceOf = (color) => 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b

const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/**
 * @param {number} rgb - The colour in the file
 * @param {?number} background - The background's luminance, or null when it isn't known
 * @param {Color} [target] - The colour to set
 * @return {Color} The colour to draw: the file's own where it can be seen, otherwise the
 *   same hue, darker or lighter
 */
export function legibleColor(rgb, background, target = new Color()) {
	const behind = background === null ? UNKNOWN_BACKGROUNDS : [background]
	if (PLAIN.has(rgb)) {
		// 21.4% is the luminance of middle grey
		return background === null ? target.set(0x808080) : target.set(background > 0.214 ? 0x000000 : 0xffffff)
	}
	target.set(rgb)
	const seen = () => Math.min(...behind.map((other) => contrast(luminanceOf(target), other)))
	if (seen() >= MIN_CONTRAST) {
		return target
	}
	const hsl = target.getHSL({})
	let best = { lightness: hsl.l, contrast: seen(), distance: 0 }
	for (let step = 0; step <= 40; step++) {
		const lightness = step / 40
		target.setHSL(hsl.h, hsl.s, lightness)
		const found = { lightness, contrast: Math.min(seen(), MIN_CONTRAST), distance: Math.abs(lightness - hsl.l) }
		if (found.contrast > best.contrast || (found.contrast === best.contrast && found.distance < best.distance)) {
			best = found
		}
	}
	return target.setHSL(hsl.h, hsl.s, best.lightness)
}
