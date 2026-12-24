/**
 * The personal settings the light viewer follows, which opens a model from Files.
 *
 * It has a look of its own, not the full viewer's defaults, so only what was saved is
 * applied: someone who never opened the settings sees what they always did. The rest of the
 * page (grid, controller, auto-rotation, measurements...) is for things it does not have or
 * does not offer to turn off, and the settings page says so.
 */

import { THEME_SETTINGS, VIEWER_CONFIG } from '../config/viewer-config.js'

const QUALITIES = ['original', 'high', 'medium', 'low']

/**
 * @param {unknown} value - A number as saved
 * @param {number} min - The least the settings page allows
 * @param {number} max - The most it allows
 * @param {(number: number) => void} use - Called with the number, held to that range, when there is one
 */
function withNumber(value, min, max, use) {
	if (typeof value === 'number' && !Number.isNaN(value)) {
		use(Math.min(max, Math.max(min, value)))
	}
}

/**
 * Apply the saved settings to the light viewer, before its model is loaded or once they
 * arrive.
 *
 * @param {object} settings - The user's saved settings
 * @param {object} viewer - What they are applied to
 * @param {object} viewer.scene - THREE.Scene, with its lights directly in it
 * @param {?object} viewer.camera - THREE.PerspectiveCamera; null once it was placed for the
 *   field of view it has
 * @param {object} viewer.controls - Its OrbitControls
 */
export function applyPreviewSettings(settings, { scene, camera, controls }) {
	const { theme, interaction, lighting, textureOptimization } = settings

	// Automatic is the preview's own grey
	if (theme?.mode === 'light' || theme?.mode === 'dark') {
		scene.background.set(THEME_SETTINGS[theme.mode].background)
	}

	if (camera) {
		withNumber(settings.camera?.fov, 30, 120, (fov) => {
			camera.fov = fov
			camera.updateProjectionMatrix()
		})
	}

	withNumber(interaction?.zoomSpeed, 0.1, 5, (speed) => { controls.zoomSpeed = speed })
	withNumber(interaction?.panSpeed, 0.1, 5, (speed) => { controls.panSpeed = speed })
	if (typeof interaction?.enableDamping === 'boolean') {
		controls.enableDamping = interaction.enableDamping
	}

	for (const child of scene.children) {
		if (child.isAmbientLight) {
			withNumber(lighting?.ambient?.intensity, 0, 5, (intensity) => { child.intensity = intensity })
		} else if (child.isDirectionalLight) {
			withNumber(lighting?.directional?.intensity, 0, 5, (intensity) => { child.intensity = intensity })
		}
	}

	// Read where a loader's textures are made (textureOptimizer.js). Files stays open for
	// long, so a quality that was reset meanwhile goes back too
	const quality = textureOptimization?.quality
	VIEWER_CONFIG.textureOptimization.quality = QUALITIES.includes(quality) ? quality : 'original'
}
