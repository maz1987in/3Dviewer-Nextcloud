/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * How Compare's "Changes" between two scans is drawn: the points added (in the open scan, with
 * nothing near them in the earlier one) and the points removed (in the earlier scan, with
 * nothing near them now), as two small clouds over the open scan. Each point is the change's
 * colour, stronger the further it is from the other scan, and keeps its change for reading
 * under the pointer. The group is a viewer overlay: it lives in the scene beside the scan, so
 * no export, thumbnail or Parts list sees it.
 */

import * as THREE from 'three'
import { ADDED_COLOR, REMOVED_COLOR, LEFT_OUT_COLOR, FAINTEST, STRONGEST } from './changeColours.js'

const added = new THREE.Color(ADDED_COLOR)
const removed = new THREE.Color(REMOVED_COLOR)
const leftOut = new THREE.Color(LEFT_OUT_COLOR)

/**
 * @param {number} change - Positive when added, negative when removed; Infinity with no
 *   other scan at all
 * @param {number} tolerance - The smallest change coloured
 * @param {number} range - The change shown at full strength
 * @return {number[]} r, g, b and alpha, from 0 to 1
 */
export function colourOf(change, tolerance, range) {
	const colour = change > 0 ? added : removed
	const size = Math.abs(change)
	const strength = Number.isFinite(size) ? Math.min(1, Math.max(0, (size - tolerance) / Math.max(range - tolerance, 1e-12))) : 1
	return [colour.r, colour.g, colour.b, FAINTEST + strength * (STRONGEST - FAINTEST)]
}

/**
 * @param {{positions: Float32Array, change: Float32Array}} side - The points of one side
 * @param {function(number): number[]} colour - The rgba of a point, from its change
 * @param {object} look - How to draw them
 * @param {number} look.size - The scan's point size
 * @param {boolean} look.sizeAttenuation - Whether that is in scene units rather than pixels
 * @param {?THREE.Plane[]} look.clippingPlanes - Its cut, if any
 * @return {THREE.Points} Them, coloured
 */
function cloudOf(side, colour, { size, sizeAttenuation, clippingPlanes }) {
	const count = side.change.length
	const colours = new Uint8Array(count * 4)
	for (let i = 0; i < count; i++) {
		const rgba = colour(side.change[i])
		for (let k = 0; k < 4; k++) {
			colours[i * 4 + k] = Math.round(rgba[k] * 255)
		}
	}
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.BufferAttribute(side.positions, 3))
	geometry.setAttribute('color', new THREE.BufferAttribute(colours, 4, true))
	geometry.setAttribute('change', new THREE.BufferAttribute(side.change, 1))
	geometry.computeBoundingSphere()
	const material = new THREE.PointsMaterial({
		// A pixel larger than the scan's own, so the colour covers the point beneath
		size: size + 1,
		sizeAttenuation,
		vertexColors: true,
		transparent: true,
		depthWrite: false,
	})
	if (clippingPlanes?.length) {
		material.clippingPlanes = clippingPlanes
	}
	const points = new THREE.Points(geometry, material)
	// After the scan, so a colour on a point of the scan wins at the same depth
	points.renderOrder = 1
	points.userData.viewerOverlay = true
	return points
}

/**
 * @param {object} result - From compare/cloudChanges.measureCloudChanges
 * @param {object} look - How the open scan's points are drawn
 * @param {number} look.size - Their size
 * @param {boolean} [look.sizeAttenuation] - Whether that is in scene units rather than pixels
 * @param {?THREE.Plane[]} [look.clippingPlanes] - Its cut, if any
 * @return {THREE.Group} The added points, then the removed, then those left out as too far
 *   from a mesh (measureSurfaceChanges' `far`), grey: each only if there are any
 */
export function createCloudChangesOverlay(result, { size, sizeAttenuation = false, clippingPlanes = null }) {
	const group = new THREE.Group()
	group.name = 'tdv-scan-changes'
	group.userData.viewerOverlay = true
	group.matrixAutoUpdate = false
	const look = { size, sizeAttenuation, clippingPlanes }
	const changeColour = (change) => colourOf(change, result.tolerance, result.range)
	const grey = [leftOut.r, leftOut.g, leftOut.b, STRONGEST]
	const far = result.far?.positions ?? new Float32Array(0)
	const sides = [
		['added', result.added, changeColour],
		['removed', result.removed, changeColour],
		// No change to read under the pointer
		['left-out', { positions: far, change: new Float32Array(far.length / 3).fill(NaN) }, () => grey],
	]
	for (const [name, side, colour] of sides) {
		if (side.change.length > 0) {
			const points = cloudOf(side, colour, look)
			points.name = `tdv-scan-changes-${name}`
			group.add(points)
		}
	}
	return group
}

/**
 * Let go of the group's geometry and materials.
 *
 * @param {THREE.Group} group - From createCloudChangesOverlay
 */
export function disposeCloudChangesOverlay(group) {
	group.removeFromParent()
	for (const points of group.children) {
		points.geometry.dispose()
		points.material.dispose()
	}
}
