/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The lights both viewers show a model in, and the one place where an intensity, from a
 * preset or the personal settings, becomes a light's.
 *
 * There are three: ambient, main and fill, in that order. All but the first come from a
 * direction rather than a place, so a model looks the same whatever its size.
 */

import { AmbientLight, DirectionalLight } from 'three'
import { LIGHT_LAYOUT, LIGHTING_PRESETS } from '../config/lightingPresets.js'

/**
 * Three's lights are in physical units, where a white surface facing a light of intensity 1
 * shows 1/π of it. A little under π, as the ambient light comes on top: at π, a white surface
 * facing the main light goes past white, and a ball gets a flat patch.
 */
const LIGHT_STRENGTH = 0.9 * Math.PI

/**
 * @param {THREE.Light[]} lights - What createViewerLights made
 * @param {number} intensity - In the numbers of the presets and settings
 */
export function setAmbientIntensity([ambient], intensity) {
	ambient.intensity = intensity * LIGHT_STRENGTH
}

/**
 * The fill goes with the main light, or turning that down would leave a model lit from below.
 *
 * @param {THREE.Light[]} lights - What createViewerLights made
 * @param {number} intensity - In the numbers of the presets and settings
 */
export function setDirectionalIntensity([, main, fill], intensity) {
	main.intensity = intensity * LIGHT_STRENGTH
	fill.intensity = main.intensity * fill.userData.share
}

/**
 * @param {THREE.Light[]} lights - What createViewerLights made
 * @param {object} preset - One of LIGHTING_PRESETS
 */
export function applyLightingPreset(lights, preset) {
	const [, main, fill] = lights
	main.position.set(preset.directional.x, preset.directional.y, preset.directional.z)
	fill.position.set(preset.fill.x, preset.fill.y, preset.fill.z)
	fill.userData.share = preset.fill.share
	setAmbientIntensity(lights, preset.ambient.intensity)
	setDirectionalIntensity(lights, preset.directional.intensity)
}

/**
 * The lights of the Default preset, for the caller to add to its scene.
 *
 * @param {object} [settings] - What the user chose in place of Default's
 * @param {number} [settings.ambientIntensity] - Of the ambient light
 * @param {number} [settings.directionalIntensity] - Of the main light
 * @return {THREE.Light[]} Ambient, main and fill
 */
export function createViewerLights({ ambientIntensity, directionalIntensity } = {}) {
	const preset = LIGHTING_PRESETS.default
	const lights = [
		new AmbientLight(LIGHT_LAYOUT.ambientColor),
		new DirectionalLight(LIGHT_LAYOUT.directionalColor),
		new DirectionalLight(LIGHT_LAYOUT.directionalColor),
	]
	applyLightingPreset(lights, preset)
	setAmbientIntensity(lights, ambientIntensity ?? preset.ambient.intensity)
	setDirectionalIntensity(lights, directionalIntensity ?? preset.directional.intensity)
	return lights
}
