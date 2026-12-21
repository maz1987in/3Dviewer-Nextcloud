/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The cross-section's cut, for picking: what the cut takes away is not drawn, so a click
 * passes through it, as do the hover readings and the statistics' pick (utils/modelScaleUtils.js
 * `firstDrawn`, which `raycastHit` uses). The cross-section gives the
 * renderer's own planes (composables/useClippingPlane.js), which it moves in place, so the
 * cut read is always the one drawn. One full viewer per page has a cross-section.
 */

let readPlanes = null

/**
 * Say where the cut's planes are read, or that there is no cut.
 *
 * @param {?function(): THREE.Plane[]} planes - The planes in world space, a point kept on the
 *   side each faces (as three.js clips); null with no cross-section
 */
export function setCutPlanes(planes) {
	readPlanes = planes
}

/**
 * Say there is no cut, if these planes are still the ones read: a viewer gone after another
 * came leaves the other's.
 *
 * @param {function(): THREE.Plane[]} planes - As given to setCutPlanes
 */
export function clearCutPlanes(planes) {
	if (readPlanes === planes) {
		readPlanes = null
	}
}

/**
 * The cut's planes now: none with no cross-section or with it off.
 *
 * @return {THREE.Plane[]} The planes
 */
export function cutPlanes() {
	return readPlanes?.() ?? []
}

/**
 * Whether a point in world space is drawn: on the kept side of every plane of the cut.
 *
 * @param {THREE.Vector3} point - The point
 * @param {THREE.Plane[]} [planes] - The cut, by default the one in force
 * @return {boolean} Whether the cut keeps it
 */
export function keptByCut(point, planes = cutPlanes()) {
	return planes.every((plane) => plane.distanceToPoint(point) >= 0)
}
