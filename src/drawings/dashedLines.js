/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Lines drawn in a line type's pattern of dashes, gaps and dots (lineTypes.js). The line
 * stays one line, for measuring and snapping; its material leaves out the gaps, by the
 * distance along the line each point of it is at (`lineDistance`).
 */

import { BufferAttribute, LineDashedMaterial } from 'three'

/** The most elements of a pattern the shader follows; a longer one is drawn solid. */
export const MAX_ELEMENTS = 16

/**
 * @param {*} pattern - A line type's pattern as the file gives it
 * @return {boolean} Whether a line drawn in it shows anything other than solid: lengths, at
 *   least one of them a dash or a dot (zero or above) and one not zero
 */
export function isPattern(pattern) {
	return Array.isArray(pattern) && pattern.every(Number.isFinite)
		&& pattern.some((length) => length !== 0) && pattern.some((length) => length >= 0)
}

/** Below this many pixels for a repeat, the line is drawn solid rather than shimmer. */
const SOLID_BELOW = 3

/**
 * Whether a point of a line is drawn: the rule the shader follows, here to be tested.
 *
 * @param {number} distance - How far along the line it is, in the drawing's units
 * @param {number[]} pattern - A dash for each length above zero, a gap below, a dot at zero
 * @param {number} pixel - How much of the line a pixel covers, in the drawing's units
 * @return {boolean} Whether it is drawn
 */
export function isDrawn(distance, pattern, pixel) {
	const period = pattern.reduce((sum, length) => sum + Math.abs(length), 0)
	if (period < SOLID_BELOW * pixel) {
		return true
	}
	const at = ((distance % period) + period) % period
	let start = 0
	for (const length of pattern) {
		if (length >= 0 && at >= start && at <= start + Math.max(length, pixel)) {
			return true
		}
		start += Math.abs(length)
	}
	return false
}

/** isDrawn, in GLSL, in place of LineDashedMaterial's own dash test. */
const DASH_TEST = `
	float tdvPixel = fwidth( vLineDistance );
	if ( tdvPeriod >= ${SOLID_BELOW.toFixed(1)} * tdvPixel ) {
		float tdvAt = mod( vLineDistance, tdvPeriod );
		bool tdvOn = false;
		float tdvStart = 0.0;
		for ( int i = 0; i < ${MAX_ELEMENTS}; i ++ ) {
			if ( i >= tdvCount ) break;
			float tdvLength = tdvPattern[ i ];
			if ( tdvLength >= 0.0 && tdvAt >= tdvStart && tdvAt <= tdvStart + max( tdvLength, tdvPixel ) ) tdvOn = true;
			tdvStart += abs( tdvLength );
		}
		if ( ! tdvOn ) discard;
	}
`

/**
 * @param {?number[]} pattern - A line type's pattern
 * @return {boolean} Whether the shader draws it; a line in any other is drawn solid
 */
export function canDash(pattern) {
	return isPattern(pattern) && pattern.length <= MAX_ELEMENTS
}

/**
 * @param {object} options - What LineBasicMaterial would be given
 * @param {?number[]} pattern - The line type's pattern
 * @return {?LineDashedMaterial} A material drawing it, or null when the line is drawn solid
 */
export function dashedMaterial(options, pattern) {
	if (!canDash(pattern)) {
		return null
	}
	const material = new LineDashedMaterial(options)
	const elements = new Float32Array(MAX_ELEMENTS)
	elements.set(pattern)
	const uniforms = {
		tdvPattern: { value: elements },
		tdvCount: { value: pattern.length },
		tdvPeriod: { value: pattern.reduce((sum, length) => sum + Math.abs(length), 0) },
	}
	material.userData.tdvPattern = pattern
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, uniforms)
		shader.fragmentShader = shader.fragmentShader
			.replace('uniform float dashSize;', 'uniform float dashSize;\nuniform float tdvPattern[ ' + MAX_ELEMENTS + ' ];\nuniform int tdvCount;\nuniform float tdvPeriod;')
			.replace(/if \( mod\( vLineDistance, totalSize \) > dashSize \) \{\s*discard;\s*\}/, DASH_TEST)
	}
	// One program for every pattern: each material brings its own uniforms
	material.customProgramCacheKey = () => 'tdv-line-type'
	return material
}

/**
 * @param {number[][][]} runs - The vertices of each line
 * @return {BufferAttribute} The distance along its line of each vertex of each segment, as
 *   LineSegments draws them: two for each segment, from the line's start
 */
export function lineDistances(runs) {
	const total = runs.reduce((sum, run) => sum + 2 * (run.length - 1), 0)
	const out = new Float32Array(total)
	let at = 0
	for (const run of runs) {
		let along = 0
		for (let i = 1; i < run.length; i++) {
			const [x0, y0, z0 = 0] = run[i - 1]
			const [x1, y1, z1 = 0] = run[i]
			out[at++] = along
			along += Math.hypot(x1 - x0, y1 - y0, z1 - z0)
			out[at++] = along
		}
	}
	return new BufferAttribute(out, 1)
}
