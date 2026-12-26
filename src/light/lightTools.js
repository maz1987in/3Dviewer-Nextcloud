/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The light viewer's tools: measuring, the cross-section and the list of parts, each the full
 * viewer's own composable, on this viewer's scene. Loaded when a visitor opens the Tools panel
 * (components/LightTools.vue), or for a link whose view is cut.
 *
 * Nothing here is saved or sent. What was made stays on the model when the panel is closed,
 * and goes when the viewer moves on to another file.
 */

import { computed, ref, watch } from 'vue'
import { Box3 } from 'three'
import { useClippingPlane } from '../composables/useClippingPlane.js'
import { useMeasurement } from '../composables/useMeasurement.js'
import { usePartsTree } from '../composables/usePartsTree.js'
import { isFlatDrawing } from '../drawings/drawing.js'
import { createCanvasPress } from '../utils/canvasPress.js'
import { readyMarkers } from '../utils/markerScale.js'
import { clearRaycastCache } from '../utils/modelScaleUtils.js'
import { createSnapHover } from '../utils/snapHover.js'
import { cutInView } from '../utils/viewLink.js'

/**
 * @param {object} viewer - What the tools need of the viewer, none of it wrapped by Vue
 * @param {THREE.Scene} viewer.scene - The scene
 * @param {THREE.WebGLRenderer} viewer.renderer - Its renderer
 * @param {THREE.Object3D} viewer.model - The model open in it
 * @param {function(): THREE.Camera} viewer.camera - The camera it is seen through
 * @param {function(): object} viewer.controls - Its orbit controls
 * @param {function(): {scale: number, perFileUnit: number, unit: string}} viewer.units -
 *   Millimetres per scene unit and per unit of the file, and the unit sizes are shown in
 * @param {function(): ?Blob} [viewer.sourceFile] - An IFC model's own file, for its names
 * @param {function(): ?{count: number, runs: number[]}} [viewer.linkedParts] - Shows what the
 *   viewer hid for a view link, and says which parts the link shows, for the list to hide the
 *   rest instead; null when it hid nothing
 * @param {function(): void} [viewer.partsChanged] - Told when other parts may be drawn
 * @return {object} The tools
 */
export function createLightTools({ scene, renderer, model, camera, controls, units, sourceFile = () => null, linkedParts = () => null, partsChanged = () => {} }) {
	const canvas = renderer.domElement
	const measurement = useMeasurement()
	const clipping = useClippingPlane()

	let root = model
	// The model the list of parts was made for
	let listed = null
	let gliding = null

	/** Put the view somewhere, over a time; at once for whoever asked for less motion. */
	const glide = (position, target, ms) => {
		cancelAnimationFrame(gliding)
		const from = { position: camera().position.clone(), target: controls().target.clone() }
		const began = window.performance.now()
		const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
		const step = () => {
			const part = still ? 1 : Math.min((window.performance.now() - began) / ms, 1)
			const eased = part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2
			camera().position.lerpVectors(from.position, position, eased)
			controls().target.lerpVectors(from.target, target, eased)
			controls().update()
			gliding = part < 1 ? requestAnimationFrame(step) : null
		}
		step()
	}

	const parts = usePartsTree({
		camera: () => ({ camera: camera(), controls: controls() }),
		animateCamera: glide,
		sourceFile,
	})

	const tab = ref(null)
	// The one to open the panel on again
	const lastTab = ref(null)

	/** Spread the cut's sliders over the model as it is placed now. */
	const measureCut = () => {
		const box = new Box3().setFromObject(root)
		if (!box.isEmpty()) {
			clipping.updateBounds(box)
		}
	}

	const unitsChanged = () => {
		const { scale, perFileUnit, unit } = units()
		measurement.setModelScale(scale, perFileUnit)
		measurement.suggestUnit(unit)
	}

	/** Hide in the list what a view link hid without one (utils/partsInView.js). */
	const takeLinkedParts = () => {
		const shown = linkedParts()
		if (shown) {
			parts.applyParts(shown)
		}
	}

	const listParts = () => {
		if (listed !== root) {
			listed = root
			// The list remembers what each part is without it, so what a link hid is shown for
			// the moment it is made; an IFC file is read first, and it stays hidden meanwhile
			parts.init(root, scene, takeLinkedParts)
		}
	}

	/**
	 * Show a tab, or none with the panel closed. A click on the model does what the tab is for.
	 *
	 * @param {?string} name - 'measure', 'crossSection', 'parts' or null
	 */
	const setTab = (name) => {
		tab.value = name
		lastTab.value = name ?? lastTab.value
		if (measurement.isActive.value !== (name === 'measure')) {
			measurement.toggleMeasurement()
		}
		if (name === 'parts') {
			listParts()
		}
		parts.setActive(name === 'parts')
	}

	const press = createCanvasPress()
	const onPointerDown = (event) => {
		press.down(event)
		parts.notePointerDown(event)
	}
	const onClick = (event) => {
		if (press.endedDrag(event)) {
			return
		}
		if (tab.value === 'measure') {
			measurement.handleClick(event, camera(), press.byTouch())
		} else if (tab.value === 'parts') {
			parts.handleClick(event, camera())
		}
	}

	measurement.init(scene)
	measurement.followModel(() => root)
	clipping.init(renderer, scene)
	measureCut()
	unitsChanged()

	canvas.addEventListener('pointerdown', onPointerDown)
	canvas.addEventListener('pointermove', press.move)
	canvas.addEventListener('click', onClick)
	const snapHover = createSnapHover({
		canvas,
		preview: (event) => measurement.previewSnap(event, camera()),
		clear: measurement.clearSnapPreview,
		blocked: () => tab.value !== 'measure',
	})

	const stopWatching = watch(() => parts.summary, () => partsChanged())

	/** What was made and is still on the model */
	const kept = computed(() => ({
		measurements: measurement.measurementCount.value > 0,
		cut: clipping.isActive.value,
		parts: parts.summary.hidden > 0 || parts.summary.isolated,
	}))

	return {
		measurement,
		clipping,
		parts,
		kept,
		lastTab,
		setTab,
		unitsChanged,

		/** Before a frame is drawn: markers stay on the model, face the camera and keep their size. */
		beforeFrame() {
			measurement.follow()
			readyMarkers(scene, { camera: camera(), controls: controls(), renderer })
		},

		/**
		 * The model was moved, or another is shown in its place: a design drawn with other
		 * settings. The cut stays; measurements and hidden parts were of the one before.
		 *
		 * @param {THREE.Object3D} next - The model now
		 */
		takeModel(next) {
			if (next !== root) {
				root = next
				measurement.clearAllMeasurements({ silent: true })
				measurement.clearCurrentMeasurement()
				listed = null
				parts.clear()
				clearRaycastCache()
				measurement.updateVisualScale()
				// Its materials are new to a cut that is on
				clipping.aroundMaterialSwap(() => {})
				setTab(tab.value)
			}
			if (clipping.isActive.value && isFlatDrawing(root)) {
				// It has no tab to turn the cut off in
				clipping.toggle()
			}
			measureCut()
			unitsChanged()
		},

		/** A view link hid some parts: hide them in the list instead, if there is one by now. */
		takeLinkedParts() {
			if (parts.summary.loaded) {
				takeLinkedParts()
			}
		},

		/** @return {?object} Which parts are drawn, for a view link; null with none hidden */
		partsInView: () => parts.captureParts(),

		/** @return {?object} The cut, for a view link; null with none */
		cutInView: () => cutInView({
			isActive: clipping.isActive.value,
			mode: clipping.mode.value,
			axis: clipping.axis.value,
			position: clipping.position.value,
			flipped: clipping.flipped.value,
			boxOffsets: clipping.boxOffsets.value,
		}),

		showCut: clipping.show,

		/** Set the cut aside for View in AR, whose scene is another size; the result puts it back. */
		hold: clipping.suspend,

		/** Let go of everything, and put the model back as it was. */
		dispose() {
			cancelAnimationFrame(gliding)
			stopWatching()
			snapHover.dispose()
			canvas.removeEventListener('pointerdown', onPointerDown)
			canvas.removeEventListener('pointermove', press.move)
			canvas.removeEventListener('click', onClick)
			tab.value = null
			parts.dispose()
			clipping.dispose()
			measurement.dispose()
			scene.getObjectByName('measurementGroup')?.removeFromParent()
		},
	}
}
