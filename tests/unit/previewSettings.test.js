/**
 * The preview in Files follows the personal settings that make sense there. It has a look of
 * its own, which stays wherever nothing was saved.
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { VIEWER_CONFIG } from '../../src/config/viewer-config.js'
import { applyPreviewSettings } from '../../src/utils/previewSettings.js'
import { createViewerLights } from '../../src/utils/viewerLights.js'

const [{ intensity: AMBIENT }, { intensity: DIRECTIONAL }] = createViewerLights({ ambientIntensity: 1, directionalIntensity: 1 })

/** The preview as ViewerComponent makes it */
function preview() {
	const scene = new THREE.Scene()
	scene.background = new THREE.Color(0xf0f0f0)
	scene.add(...createViewerLights())
	const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000)
	const controls = new OrbitControls(camera, document.createElement('div'))
	controls.enableDamping = true
	return { scene, camera, controls }
}

/** What the settings change of it */
const look = ({ scene, camera, controls }) => ({
	background: `#${scene.background.getHexString()}`,
	fov: camera.fov,
	zoomSpeed: controls.zoomSpeed,
	panSpeed: controls.panSpeed,
	damping: controls.enableDamping,
	// In the numbers of the settings
	ambient: scene.children.find((c) => c.isAmbientLight).intensity / AMBIENT,
	directional: scene.children.find((c) => c.isDirectionalLight).intensity / DIRECTIONAL,
	textures: VIEWER_CONFIG.textureOptimization.quality,
})
const applied = (settings) => {
	const viewer = preview()
	applyPreviewSettings(settings, viewer)
	return look(viewer)
}
const OWN = { background: '#f0f0f0', fov: 75, zoomSpeed: 1, panSpeed: 1, damping: true, ambient: 2, directional: 1, textures: 'original' }

afterEach(() => {
	VIEWER_CONFIG.textureOptimization.quality = 'original'
})

test('what was saved is used', () => {
	expect(applied({
		theme: { mode: 'dark' },
		camera: { fov: 40 },
		interaction: { zoomSpeed: 0.3, panSpeed: 2, enableDamping: false },
		lighting: { ambient: { intensity: 4 }, directional: { intensity: 0 } },
		textureOptimization: { quality: 'low' },
	})).toEqual({ background: '#1a1a1a', fov: 40, zoomSpeed: 0.3, panSpeed: 2, damping: false, ambient: 4, directional: 0, textures: 'low' })
})

test('Light is the viewer\'s own white', () => {
	expect(applied({ theme: { mode: 'light' } })).toEqual({ ...OWN, background: '#ffffff' })
})

test.each([
	['nothing', {}],
	['an empty list, as PHP sends it', []],
	['the automatic theme', { theme: { mode: 'auto' } }],
	['settings of the full viewer alone', { grid: { visible: true }, performance: { enableAntialiasing: false }, animation: { autoRotate: { enabled: true } } }],
	['values that are none', { theme: { mode: 'sepia' }, camera: { fov: null }, interaction: { zoomSpeed: 'fast', enableDamping: null }, lighting: { ambient: [] }, textureOptimization: { quality: 'toString' } }],
])('with %s saved, the preview has its own look', (_label, settings) => {
	expect(applied(settings)).toEqual(OWN)
})

test('a number outside what the settings page allows is brought into it', () => {
	expect(applied({ camera: { fov: 3 }, interaction: { zoomSpeed: 0, panSpeed: 99 } })).toEqual({ ...OWN, fov: 30, zoomSpeed: 0.1, panSpeed: 5 })
})

test('a camera already placed keeps its field of view', () => {
	const viewer = preview()
	applyPreviewSettings({ camera: { fov: 40 }, theme: { mode: 'dark' } }, { ...viewer, camera: null })
	expect(look(viewer)).toEqual({ ...OWN, background: '#1a1a1a' })
})

test('the texture quality goes back to the original once it is reset', () => {
	applied({ textureOptimization: { quality: 'low' } })
	expect(applied({}).textures).toBe('original')
})
