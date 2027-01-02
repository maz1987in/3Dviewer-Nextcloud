/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'

/**
 * A model's size in the order it is written everywhere: width × depth × height, as the "3D"
 * tab of the Files sidebar writes it, and width × height for a drawing.
 *
 * @param {{x: number, y: number, z: number}} size - Its box in the scene, where y is up
 * @param {boolean} [flat] - It is a drawing in one plane
 * @return {number[]} The sides, in that order
 */
export const sidesOf = ({ x, y, z }, flat = false) => (flat ? [x, y] : [x, z, y])

// How far apart two 32-bit coordinates must be to be told from each other, for a coordinate of 1
const NOISE = 2 ** -23

/**
 * A model's size without the rounding errors of the sums behind it: a sheet that was turned
 * lies 2e-16 mm high, and is 0 high. A side goes when it is smaller than the coordinates of
 * the longest side can tell, a ten-millionth of it, which no real thickness is.
 *
 * @param {{x: number, y: number, z: number}} size - The sides of its box
 * @return {{x: number, y: number, z: number}} The same, with such a side as 0
 */
export function withoutNoise({ x, y, z }) {
	const least = Math.max(x, y, z) * NOISE
	const side = (length) => (length < least ? 0 : length)
	return { x: side(x), y: side(y), z: side(z) }
}

/**
 * What the numbers of a size are, in their order, and where their unit comes from.
 *
 * @param {'chosen'|'default'|'file'} source - The unit was set for the file, is assumed, or is recorded in it
 * @param {boolean} flat - It is a drawing in one plane
 * @param {string} unit - The unit's symbol
 * @return {string} In the user's language
 */
export function sizeNote(source, flat, unit) {
	if (flat) {
		switch (source) {
		case 'chosen':
			return t('threedviewer', 'Width × height, in the unit set for this file')
		case 'default':
			return t('threedviewer', 'Width × height. This file names no unit, so {unit} is a guess; it can be set on the file in 3D Viewer.', { unit })
		default:
			return t('threedviewer', 'Width × height, in the unit the file records')
		}
	}
	switch (source) {
	case 'chosen':
		return t('threedviewer', 'Width × depth × height, in the unit set for this file')
	case 'default':
		return t('threedviewer', 'Width × depth × height. This format records no unit, so {unit} is a guess; it can be set on the file in 3D Viewer.', { unit })
	default:
		return t('threedviewer', 'Width × depth × height, in the unit the file records')
	}
}
