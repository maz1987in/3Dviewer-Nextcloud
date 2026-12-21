/**
 * The settings of the open OpenSCAD design, as the viewer draws it with them. A change is
 * drawn a moment after the last one, in a worker; a newer change ends the drawing under way,
 * and one that fails leaves the model as it was and says why. Nothing is saved: the file
 * keeps its own values, and a view link carries those chosen (utils/viewLink.js).
 */

import { shallowRef } from 'vue'
import { designOf } from '../openscad/designs.js'
import { changedValues, linkedValues } from '../openscad/parameters.js'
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

	/**
	 * @return {Promise<boolean>} Whether the design was drawn and shown with the values
	 *   chosen; not when a newer change took over, or it failed
	 */
	const draw = async () => {
		const controller = new AbortController()
		running = controller
		const drawing = design
		try {
			const { redrawDesign } = await import('../loaders/types/scad.js')
			const object = await redrawDesign(drawing, state.value.values, controller)
			if (controller.signal.aborted) {
				disposeObject(object)
				return false
			}
			onDrawn(object)
			state.value = { ...state.value, busy: false, error: '' }
			return true
		} catch (error) {
			if (controller.signal.aborted) {
				return false
			}
			logger.warn('useScadDesign', 'The design was not drawn', error)
			state.value = { ...state.value, busy: false, error: error.message }
			return false
		}
	}

	const choose = (values) => {
		stop()
		const changed = state.value.parameters.some(({ name, initial }) => name in values && String(values[name]) !== String(initial))
		state.value = { ...state.value, values, changed, busy: true }
	}

	const drawWith = (values) => {
		choose(values)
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

	/**
	 * Draw the design with the settings a view link gives it, at once: nobody is typing.
	 *
	 * @param {object} linked - The link's settings, by name, unchecked
	 * @return {?Promise<boolean>} Whether it was drawn with them (`draw`); null when none of
	 *   them is one the design offers
	 */
	const take = (linked) => {
		const values = state.value ? linkedValues(state.value.parameters, linked) : null
		if (!values) {
			return null
		}
		choose(values)
		return draw()
	}

	/** @return {?object} The settings chosen that differ from the file, for a view link; null for none */
	const changes = () => (state.value ? changedValues(state.value.parameters, state.value.values) : null)

	return { state, describe, set, reset, take, changes, dispose: stop }
}
