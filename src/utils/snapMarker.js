/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What a click would pick, drawn under the pointer before it is made: a square on a corner,
 * a dot on an edge, a ring on a centre, as CAD programs mark them.
 */

import * as THREE from 'three'
import { MARKER_COLORS } from '../config/viewer-config.js'

/** Its size on the screen, as a radius in CSS px, however near the model is */
const MARKER_PX = 9

/** Each from its inner to its outer radius, as parts of the marker's; and how many sides */
const SHAPES = {
	corner: [0.7, 1, 4],
	edge: [0, 0.55, 24],
	centre: [0.7, 1, 32],
}
/** How far the dark edge reaches past it, so it shows on a model of any colour */
const RIM = 0.15

/**
 * @param {function(): ?THREE.Object3D} getGroup - What the markers are drawn in
 * @return {{show: function({point: THREE.Vector3, kind: string}, function(): number): void, hide: function(): void}}
 *   `show` marks a point, given what says the most the marker's radius may be in the scene
 */
export function createSnapMarker(getGroup) {
	let marker = null
	let shown = null

	const hide = () => {
		if (!marker) {
			return
		}
		marker.removeFromParent()
		for (const { geometry, material } of [marker, ...marker.children]) {
			geometry.dispose()
			material.dispose()
		}
		marker = null
	}

	const draw = (inner, outer, sides, color, renderOrder) => {
		const mesh = new THREE.Mesh(
			new THREE.RingGeometry(Math.max(inner, 0), outer, sides, 1, Math.PI / 4),
			new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthTest: false }),
		)
		mesh.name = 'measurementSnap'
		mesh.renderOrder = renderOrder
		return mesh
	}

	const show = ({ point, kind }, getSize) => {
		const group = getGroup()
		if (!group) {
			return
		}
		if (marker?.parent !== group || shown !== kind) {
			hide()
			const size = getSize()
			const [inner, outer, sides] = SHAPES[kind]
			marker = draw(inner * size, outer * size, sides, MARKER_COLORS.measurement, 1001)
			marker.add(draw((inner - RIM) * size, (outer + RIM) * size, sides, MARKER_COLORS.labelSurface, 1000))
			// Turned to the viewer and held to its size before each frame (markerScale.js)
			marker.userData.isBillboard = true
			marker.userData.limit = { size, px: MARKER_PX }
			group.add(marker)
			shown = kind
		}
		marker.position.copy(point)
	}

	return { show, hide }
}
