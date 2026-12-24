/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The lights of both viewers and of the thumbnail renderer. Plain data with no imports, so a
 * Web Worker can load it: the Vue composable and the viewer config both reach for DOM globals
 * the worker lacks.
 *
 * Intensities are in the numbers of the personal settings, which know nothing of three's
 * physical units: utils/viewerLights.js and renderThumbnail.js allow for those.
 */

/** Neutral light, so a model shows the colours it has. */
export const LIGHT_LAYOUT = {
	ambientColor: 0x404040,
	directionalColor: 0xffffff,
}

/**
 * Named lighting presets; `default` is the viewer's initial lighting. `fill` is a second,
 * weaker light for what the main one leaves dark, `share` its strength beside the main one's.
 *
 * With a matt white surface, none of them goes past white, where its form would be lost, and
 * the top, the front and the side of a box differ (viewerLights.test.js).
 */
export const LIGHTING_PRESETS = {
	default: {
		label: 'Default',
		ambient: { intensity: 2.0 },
		directional: { intensity: 1.0, x: 8, y: 12, z: 6 },
		fill: { share: 0.35, x: -6, y: -4, z: -7 },
	},
	// Soft light from both sides of the front
	studio: {
		label: 'Studio',
		ambient: { intensity: 3.3 },
		directional: { intensity: 0.75, x: 5, y: 12, z: 7 },
		fill: { share: 0.45, x: -8, y: 4, z: 6 },
	},
	// A high sun under a bright sky
	outdoor: {
		label: 'Outdoor',
		ambient: { intensity: 5.0 },
		directional: { intensity: 0.8, x: -5, y: 15, z: 10 },
		fill: { share: 0, x: 0, y: -1, z: 0 },
	},
	// A low lamp from the side, which brings out relief, and a little light from behind: from
	// under the model, as its reflection in a table or a floor would blind
	dramatic: {
		label: 'Dramatic',
		ambient: { intensity: 1.0 },
		directional: { intensity: 1.05, x: 10, y: 5, z: 2 },
		fill: { share: 0.25, x: -8, y: -2, z: -5 },
	},
	// Nearly the same light all around, to compare colours
	flat: {
		label: 'Flat',
		ambient: { intensity: 12.0 },
		directional: { intensity: 0.3, x: 2, y: 10, z: 6 },
		fill: { share: 0, x: 0, y: -1, z: 0 },
	},
}

/**
 * The light of every thumbnail. Not the presets': the ones already stored were drawn under it,
 * and MeshRenderer.php draws the server's under the same.
 */
export const THUMBNAIL_LIGHTS = {
	ambient: { intensity: 2.0 },
	directional: { intensity: 1.0, x: 10, y: 10, z: 5 },
	point: { intensity: 0.5, distance: 100, x: -10, y: 10, z: -10 },
}
