/**
 * The settings of the open OpenSCAD design, as the viewer draws it with them. A change is
 * drawn a moment after the last one, in a worker; a newer change ends the drawing under way,
 * and one that fails leaves the model as it was and says why. The design keeps its own
 * values: a view link carries those chosen (utils/viewLink.js), and they can be saved as a
 * parameter set in the JSON file beside it, as OpenSCAD keeps them (openscad/parameterSets.js).
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { shallowRef } from 'vue'
import { designOf, reportOf } from '../openscad/designs.js'
import { changedValues, linkedValues } from '../openscad/parameters.js'
import { missingFilesToast } from '../utils/missingFilesToast.js'
import { disposeObject } from '../utils/three-utils.js'
import { logger } from '../utils/logger.js'

/** How long a setting rests before the design is drawn with it, in ms */
const DRAW_AFTER = 250

/**
 * @param {THREE.Object3D} object - A design as drawn
 * @return {string[]} What may be missing or wrong in it, a line each
 */
function problemsOf(object) {
	const { missing, problems } = reportOf(object)
	return missing.length > 0 ? [missingFilesToast(missing).message, ...problems] : problems
}

/**
 * @param {Error} error - Why a parameter set was not saved
 * @return {string} Why, in the viewer's words
 */
function saveProblem(error) {
	if (error?.name === 'NotSetsFile') {
		return t('threedviewer', 'The JSON file beside the design holds something else, so the set was not saved in it.')
	}
	return t('threedviewer', 'The set could not be saved. Check that you have space and can change files in this folder, then try again.')
}

/**
 * @param {object} options - Options
 * @param {function(THREE.Object3D): void} options.onDrawn - Given the model drawn with the
 *   new settings, to show in place of the last
 * @return {object} The settings' state and the calls that change them
 */
export function useScadDesign({ onDrawn }) {
	// { parameters, values, changed, busy, error, problems, sets, set, canSave, saving, saveError,
	// saved }, or null while no design with settings is open. `problems` is what OpenSCAD
	// reported of the model shown. `set` is the name of the parameter set
	// chosen, '' for the file's own values, and null once a setting is changed by hand
	const state = shallowRef(null)

	let design = null
	let place = null
	// Counts the designs opened, so what is read or saved for one is not shown for the next
	let opening = 0
	let timer = null
	let running = null

	const stop = () => {
		clearTimeout(timer)
		running?.abort()
		running = null
	}

	const update = (changes) => {
		state.value = { ...state.value, ...changes }
	}

	/**
	 * Read the design's parameter sets, for the design still open.
	 *
	 * @param {number} opened - Which opening of a design they are for
	 */
	const readSets = async (opened) => {
		try {
			const { readParameterSets } = await import('../openscad/parameterSets.js')
			const { sets, canSave } = await readParameterSets(place)
			if (opened === opening && state.value) {
				update({ sets, canSave })
			}
		} catch (error) {
			logger.warn('useScadDesign', 'The parameter sets were not read', error)
		}
	}

	/**
	 * Start over for the model just opened.
	 *
	 * @param {?THREE.Object3D} object - The model, or null for none
	 * @param {?import('../openscad/parameterSets.js').DesignPlace} [where] - Where the design
	 *   is, for its parameter sets; none are read or saved without it
	 */
	const describe = (object, where = null) => {
		stop()
		opening++
		design = designOf(object)
		place = where?.name ? where : null
		state.value = design?.parameters?.length
			? { parameters: design.parameters, values: {}, changed: false, busy: false, error: '', problems: problemsOf(object), sets: [], set: '', canSave: false, saving: false, saveError: '', saved: '' }
			: null
		if (state.value && place) {
			readSets(opening)
		}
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
			const problems = problemsOf(object)
			onDrawn(object)
			state.value = { ...state.value, busy: false, error: '', problems }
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

	const choose = (values, set = null) => {
		stop()
		const changed = state.value.parameters.some(({ name, initial }) => name in values && String(values[name]) !== String(initial))
		state.value = { ...state.value, values, changed, busy: true, set, saved: '' }
	}

	const drawWith = (values, set = null) => {
		choose(values, set)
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
			drawWith({}, '')
		}
	}

	/**
	 * Draw the design with a parameter set's settings; those it doesn't give stay as the
	 * file has them.
	 *
	 * @param {string} name - The set, or '' for the file's own values
	 */
	const useSet = async (name) => {
		if (!state.value) {
			return
		}
		const set = state.value.sets.find((one) => one.name === name)
		if (!set) {
			reset()
			return
		}
		const { setValues } = await import('../openscad/parameterSets.js')
		drawWith(setValues(state.value.parameters, set.values), name)
	}

	/**
	 * Save the settings as they are as a parameter set, replacing one of the same name.
	 *
	 * @param {string} name - What to call it
	 * @return {Promise<boolean>} Whether it was saved
	 */
	const saveSet = async (name) => {
		const named = String(name ?? '').trim()
		if (!state.value || !place || !named || state.value.saving) {
			return false
		}
		const opened = opening
		update({ saving: true, saveError: '', saved: '' })
		try {
			const { encodeSet, saveParameterSet } = await import('../openscad/parameterSets.js')
			const sets = await saveParameterSet(place, named, encodeSet(state.value.parameters, state.value.values))
			if (opened === opening) {
				update({ sets, set: named, saving: false, saved: named })
			}
			return true
		} catch (error) {
			logger.warn('useScadDesign', 'The parameter set was not saved', error)
			if (opened === opening) {
				update({ saving: false, saveError: saveProblem(error) })
			}
			return false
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

	return { state, describe, set, reset, useSet, saveSet, take, changes, dispose: stop }
}
