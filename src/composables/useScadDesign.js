/**
 * The settings of the open OpenSCAD design, as the viewer draws it with them. A change is
 * drawn a moment after the last one, in a worker; a newer change ends the drawing under way,
 * and one that fails leaves the model as it was and says why. Nothing is saved: the file
 * keeps its own values.
 */

import { shallowRef } from 'vue'
import { designOf } from '../openscad/designs.js'
import { disposeObject } from '../utils/three-utils.js'
import { logger } from '../utils/logger.js'

/** How long a setting rests before the design is drawn with it, in ms */
const DRAW_AFTER = 250

/**
 * @param {object} options - Options
 * @param {function(THREE.Object3D): void} options.onDrawn - Given the model drawn with the
 *   new settings, to show in place of the last
 * @return {object} The settings' state and the calls that change them
 */
export function useScadDesign({ onDrawn }) {
	// { parameters, values, changed, busy, error }, or null while no design with settings is open
	const state = shallowRef(null)

	let design = null
	let timer = null
	let running = null

	const stop = () => {
		clearTimeout(timer)
		running?.abort()
		running = null
	}

	/**
	 * Start over for the model just opened.
	 *
	 * @param {?THREE.Object3D} object - The model, or null for none
	 */
	const describe = (object) => {
		stop()
		design = designOf(object)
		state.value = design?.parameters?.length ? { parameters: design.parameters, values: {}, changed: false, busy: false, error: '' } : null
	}

	const draw = async () => {
		const controller = new AbortController()
		running = controller
		const drawing = design
		try {
			const { redrawDesign } = await import('../loaders/types/scad.js')
			const object = await redrawDesign(drawing, state.value.values, controller)
			if (controller.signal.aborted) {
				disposeObject(object)
				return
			}
			onDrawn(object)
			state.value = { ...state.value, busy: false, error: '' }
		} catch (error) {
			if (controller.signal.aborted) {
				return
			}
			logger.warn('useScadDesign', 'The design was not drawn', error)
			state.value = { ...state.value, busy: false, error: error.message }
		}
	}

	const drawWith = (values) => {
		stop()
		const changed = state.value.parameters.some(({ name, initial }) => name in values && String(values[name]) !== String(initial))
		state.value = { ...state.value, values, changed, busy: true }
		timer = setTimeout(draw, DRAW_AFTER)
	}

	/**
	 * @param {string} name - A setting
	 * @param {number|string|boolean|number[]} value - What it is now
	 */
	const set = (name, value) => {
		if (state.value) {
			drawWith({ ...state.value.values, [name]: value })
		}
	}

	/** Back to the values in the file. */
	const reset = () => {
		if (state.value) {
			drawWith({})
		}
	}

	return { state, describe, set, reset, dispose: stop }
}
