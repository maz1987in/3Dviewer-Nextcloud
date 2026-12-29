/*!
 * SPDX-FileCopyrightText: 2025 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Fixed-look thumbnail renderer. Every thumbnail, whether made in the viewer or in a
 * background worker, goes through here so they all look the same: transparent
 * background, the same lights and the viewer's default camera framing.
 *
 * Runs in a Web Worker as well as on the main thread, so it must not touch `document`
 * or `window`, and imports only plain-data config modules (not viewer-config.js) and
 * the plain registries of what viewer tools changed (ownDisplayState and its parts).
 */

import {
	AmbientLight,
	Box3,
	DirectionalLight,
	PerspectiveCamera,
	PointLight,
	Scene,
	WebGLRenderer,
} from 'three'
import { DEFAULT_CAMERA_FOV } from '../config/cameraDefaults.js'
import { LIGHT_LAYOUT, THUMBNAIL_LIGHTS } from '../config/lightingPresets.js'
import { createMetalReflections } from '../utils/metalReflections.js'
import { isFill, isFlatDrawing } from '../drawings/drawing.js'
import { withOwnDisplayState } from '../utils/ownDisplayState.js'
import { computeCameraFit } from './cameraFit.js'
import { EmptyModelError } from './errors.js'

// Defined beside the worker's own errors; re-exported so callers keep one import site
export { EmptyModelError }

const DEFAULT_SIZE = 512
const PNG = 'image/png'
/**
 * How much stronger the lights are than their numbers. Three's lights are in physical units,
 * where a white surface facing a light of intensity 1 shows 1/π of it. At π, a surface facing
 * the light shows its own colour. MeshRenderer.php draws the server's thumbnails under the
 * same light.
 */
const LIGHT_STRENGTH = Math.PI

/**
 * Add the thumbnails' lights to a scene.
 *
 * @param {THREE.Scene} scene - Scene to light
 */
function addDefaultLights(scene) {
	const { ambient, directional, point } = THUMBNAIL_LIGHTS

	scene.add(new AmbientLight(LIGHT_LAYOUT.ambientColor, ambient.intensity * LIGHT_STRENGTH))

	const main = new DirectionalLight(LIGHT_LAYOUT.directionalColor, directional.intensity * LIGHT_STRENGTH)
	main.position.set(directional.x, directional.y, directional.z)
	scene.add(main)

	const back = new PointLight(LIGHT_LAYOUT.directionalColor, point.intensity * LIGHT_STRENGTH, point.distance)
	back.position.set(point.x, point.y, point.z)
	scene.add(back)
}

/**
 * Encode the canvas as a PNG blob.
 *
 * @param {HTMLCanvasElement|OffscreenCanvas} canvas - Canvas holding the rendered frame
 * @return {Promise<Blob>} The PNG
 */
function encodePng(canvas) {
	if (typeof canvas.convertToBlob === 'function') {
		return canvas.convertToBlob({ type: PNG })
	}
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) {
				resolve(blob)
			} else {
				reject(new Error('Could not encode the thumbnail as PNG'))
			}
		}, PNG)
	})
}

/**
 * Draw a drawing with lines three pixels wide. WebGL draws them one wide, which is lost when
 * the picture is shown at a fraction of its size, so the same view is drawn again a pixel to
 * every side of itself. What is painted first goes first all nine times, or a mask or a
 * fill would take away the width of the lines on it; and fills are drawn once, or those
 * that can be seen through would be solid.
 *
 * @param {THREE.WebGLRenderer} renderer - The thumbnail's renderer
 * @param {THREE.Scene} scene - The scene holding the drawing
 * @param {THREE.PerspectiveCamera} camera - The camera facing it
 * @param {number} size - Width and height of the picture in pixels
 */
function renderBold(renderer, scene, camera, size) {
	renderer.autoClear = false
	renderer.clear()
	const layers = new Map()
	scene.traverse((object) => {
		if (object.isMesh || object.isLine || object.isPoints) {
			layers.set(object, object.layers.mask)
			object.layers.mask = 0
		}
	})
	const turns = [...new Set([...layers.keys()].map(({ renderOrder }) => renderOrder))].sort((a, b) => a - b)
		.map((order) => [...layers.keys()].filter(({ renderOrder }) => renderOrder === order))
	try {
		for (const objects of turns) {
			objects.forEach((object) => { object.layers.mask = layers.get(object) })
			const reach = objects.every(isFill) ? 0 : 1
			for (let x = -reach; x <= reach; x++) {
				for (let y = -reach; y <= reach; y++) {
					camera.setViewOffset(size, size, x, y, size, size)
					renderer.render(scene, camera)
				}
			}
			objects.forEach((object) => { object.layers.mask = 0 })
		}
	} finally {
		layers.forEach((mask, object) => { object.layers.mask = mask })
		camera.clearViewOffset()
	}
}

/**
 * Render a model to a transparent PNG.
 *
 * The model is placed in a temporary scene for the render and put back under its
 * original parent afterwards; its materials and transforms are not modified. It is
 * framed and drawn as it is, whatever a viewer tool is showing of it (see
 * ownDisplayState.js): a render mode's stand-ins (Clay, Normals, X-ray) come off and a
 * G-code layer the layer slider hid is drawn. The viewer's state is back before the
 * image is encoded.
 *
 * @param {THREE.Object3D} object3D - Model to render
 * @param {object} options - Render options
 * @param {HTMLCanvasElement|OffscreenCanvas} options.canvas - Canvas to render on
 * @param {number} [options.size] - Width and height in pixels
 * @param {number} [options.fovDegrees] - Camera field of view, the viewer default when omitted
 * @return {Promise<Blob>} The PNG
 * @throws {EmptyModelError} When the model has no geometry to frame
 */
export async function renderThumbnail(object3D, { canvas, size = DEFAULT_SIZE, fovDegrees } = {}) {
	const renderer = new WebGLRenderer({
		canvas,
		alpha: true,
		preserveDrawingBuffer: true,
		antialias: true,
	})

	const originalParent = object3D.parent
	const originalIndex = originalParent ? originalParent.children.indexOf(object3D) : -1
	const scene = new Scene()
	const reflections = createMetalReflections()
	let moved = false
	// A splat is drawn by Spark, after its sort for the camera (splats/sparkHost.js)
	const splat = Boolean(object3D.userData?.tdvSplat)
	let spark = null

	/**
	 * Take the model out of the temporary scene and back under its original parent.
	 * Safe to call more than once, and a no-op if the model never left its parent.
	 */
	const restoreModel = () => {
		if (!moved) {
			return
		}
		moved = false
		scene.remove(object3D)
		if (originalParent) {
			// Back at its old index, so sibling order is unchanged
			originalParent.children.splice(originalIndex, 0, object3D)
			object3D.parent = originalParent
		}
		object3D.updateWorldMatrix(true, true)
	}

	try {
		renderer.setClearColor(0x000000, 0)
		renderer.setPixelRatio(1)
		renderer.setSize(size, size, false)

		let camera = null
		// Scene.add detaches the model from its parent, so its world matrix is now
		// relative to the scene, which is what both the fit and the render use.
		scene.add(object3D)
		moved = true
		addDefaultLights(scene)

		// The model as it is, whatever a viewer tool is showing of it, for the fit as well
		// as the render: a part a tool moved is framed where the model puts it
		withOwnDisplayState(object3D, () => {
			object3D.updateWorldMatrix(true, true)

			const fov = fovDegrees ?? DEFAULT_CAMERA_FOV
			const facing = isFlatDrawing(object3D)
			const fit = computeCameraFit(new Box3().setFromObject(object3D), fov, { facing })
			if (!fit) {
				throw new EmptyModelError()
			}

			// Same near/far scaling the viewer applies after fitting
			const distance = fit.position[2] - fit.target[2]
			camera = new PerspectiveCamera(fov, 1, distance / 100, distance * 100)
			camera.position.set(...fit.position)
			camera.lookAt(...fit.target)
			camera.updateMatrixWorld()

			if (!splat) {
				// The room of a renderer of its own; a live model gets the viewer's back
				const takeAway = reflections.apply(object3D)
				try {
					if (facing) {
						renderBold(renderer, scene, camera, size)
					} else {
						renderer.render(scene, camera)
					}
				} finally {
					takeAway()
				}
			}
		})
		if (splat) {
			const { attachSpark } = await import('../splats/sparkHost.js')
			spark = await attachSpark(scene, renderer)
			await spark.prepare(camera)
			renderer.render(scene, camera)
		}

		// The render is synchronous and the encode snapshots the bitmap when it is
		// called, so give a live model back to its parent before awaiting the encode:
		// the viewer's frame loop must not draw without it in the meantime.
		const encoded = encodePng(canvas)
		restoreModel()

		// Encode before the context is lost, or the drawing buffer is gone
		return await encoded
	} finally {
		spark?.dispose()
		restoreModel()
		scene.clear()
		reflections.dispose()
		renderer.dispose()
		renderer.forceContextLoss()
	}
}
