/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Drawn beside each other, the smaller of two is a speck from here on
const SPECK = 100
// Sizes this close are taken for the same part's, or another version of it
const ALIKE = 2

const timesApart = (ratio) => Math.max(ratio, 1 / ratio)

/**
 * How much larger another file is drawn beside the open one, for both to be at their true size.
 * Many tools write millimetres into a glTF, whose unit is the metre: at its true size, a part of
 * 60 mm would be 60 m long. Where the units make one of the two a speck and the numbers alone are
 * alike, the unit is not believed, and the two are drawn by their numbers.
 *
 * @param {number} openSize - The open model's largest side, in its own units
 * @param {number} comparedSize - The other's, in its own
 * @param {number} unitRatio - The other's unit over the open one's
 * @return {number} The scale to draw the other at
 */
export function besideScale(openSize, comparedSize, unitRatio) {
	if (!Number.isFinite(unitRatio) || unitRatio <= 0) {
		return 1
	}
	const byNumbers = comparedSize / openSize
	return timesApart(byNumbers * unitRatio) >= SPECK && timesApart(byNumbers) <= ALIKE ? 1 : unitRatio
}
