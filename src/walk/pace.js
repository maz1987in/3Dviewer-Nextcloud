/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/** The sizes a place one walks through has, in metres; outside them the unit is wrong */
const PLACE = { min: 2, max: 5000 }
/** How long a model with a wrong unit is taken to be, in metres */
const ASSUMED = 20

/**
 * How Walk goes about a model, from its size.
 *
 * @param {number} size - Its longest side, in scene units
 * @param {number} millimetresPerUnit - Millimetres per scene unit (sourceUnits.js)
 * @return {{speed: number, reach: number, near: number}} In scene units: how far a second
 *   takes one, how far ahead the point looked at is, and how near something is still drawn
 */
export function paceFor(size, millimetresPerUnit) {
	const measured = size * millimetresPerUnit / 1000
	const known = measured >= PLACE.min && measured <= PLACE.max
	const metres = known ? measured : ASSUMED
	const metre = size / metres
	// A link to a view draws from a hundredth to a hundred times this distance, and is taken
	// for a target no nearer than a hundredth of the model (viewLink.js, isUsableCamera)
	const reach = size / 20
	return {
		speed: Math.min(Math.max(metres / 10, 1.5), 6) * metre,
		reach,
		near: Math.min(0.1 * metre, reach / 100),
	}
}
