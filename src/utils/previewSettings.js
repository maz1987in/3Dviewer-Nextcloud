/**
 * The personal settings the light viewer follows, which opens a model from Files.
 *
 * It has a look of its own, not the full viewer's defaults, so only what was saved is
 * applied: someone who never opened the settings sees what they always did. The rest of the
 * page (grid, controller, auto-rotation, measurements...) is for things it does not have or
 * does not offer to turn off, and the settings page says so.
 */

import { THEME_SETTINGS, usableSettings, VIEWER_CONFIG } from '../config/viewer-config.js'
import { setAmbientIntensity, setDirectionalIntensity } from './viewerLights.js'

const QUALITIES = ['original', 'high', 'medium', 'low']

/**
 * Apply the saved settings to the light viewer, before its model is loaded or once they
 * arrive.
 *
 * @param {object} settings - The user's saved settings
 * @param {object} viewer - What they are applied to
 * @param {object} viewer.scene - THREE.Scene, with createViewerLights' directly in it
 * @param {?object} viewer.camera - THREE.PerspectiveCamera; null once it was placed for the
 *   field of view it has
 * @param {object} viewer.controls - Its OrbitControls
 */
export function applyPreviewSettings(settings, { scene, camera, controls }) {
	const { theme, camera: lens, interaction = {}, lighting, textureOptimization } = usableSettings(settings)

	// Automatic is the preview's own grey
	if (theme?.mode === 'light' || theme?.mode === 'dark') {
		scene.background.set(THEME_SETTINGS[theme.mode].background)
	}

	if (camera && lens?.fov) {
		camera.fov = lens.fov
		camera.updateProjectionMatrix()
	}

	controls.zoomSpeed = interaction.zoomSpeed ?? controls.zoomSpeed
	controls.panSpeed = interaction.panSpeed ?? controls.panSpeed
	if (typeof interaction.enableDamping === 'boolean') {
		controls.enableDamping = interaction.enableDamping
	}

	const lights = scene.children.filter((child) => child.isLight)
	if (lighting?.ambient?.intensity !== undefined) {
		setAmbientIntensity(lights, lighting.ambient.intensity)
	}
	if (lighting?.directional?.intensity !== undefined) {
		setDirectionalIntensity(lights, lighting.directional.intensity)
	}

	// Read where a loader's textures are made (textureOptimizer.js). Files stays open for
	// long, so a quality that was reset meanwhile goes back too
	const quality = textureOptimization?.quality
	VIEWER_CONFIG.textureOptimization.quality = QUALITIES.includes(quality) ? quality : 'original'
}
