/**
 * Align's fit saved with the open model, for the pair compared: the model and another
 * Nextcloud file, or one of its versions. When a pair is compared, a fit saved for it is
 * asked for and laid as Align would lay it; someone who may edit the model saves the fit in
 * view, or forgets the one saved. Signed in only.
 */

import { computed, ref, toRaw } from 'vue'
import { alignmentKey, fetchAlignment, saveAlignment, forgetAlignment } from '../utils/alignmentsApi.js'

/**
 * @param {?{matrix: number[], medianMm: number}} a - A fit
 * @param {?{matrix: number[], medianMm: number}} b - Another
 * @return {boolean} Whether they are the same fit
 */
const sameFit = (a, b) => Boolean(a && b && a.medianMm === b.medianMm && a.matrix.length === b.matrix.length && a.matrix.every((value, i) => value === b.matrix[i]))

/**
 * @param {object} options - Options
 * @param {object} options.comparison - useComparison's API
 * @param {function(): ?(number|string)} options.fileId - The open model's file id
 * @param {function(): boolean} options.isPublic - Whether this is a public page
 * @param {function(): ?object} options.openRoot - The open model's root
 * @param {function(): number} options.openMmPerUnit - Millimetres in one scene unit of the open model
 * @param {function(): void} options.onApplied - Called once a saved fit is laid, to show it
 * @return {object} `canEdit`, `saved`, `canSave`, `busy`, and `load`, `save`, `forget`, `reset`
 */
export function useSavedAlignment({ comparison, fileId, isPublic, openRoot, openMmPerUnit, onApplied }) {
	// Whether the caller may save or forget a fit for this pair
	const canEdit = ref(false)
	// The fit saved for this pair, as the server holds it, or null
	const savedFit = ref(null)
	const busy = ref(false)

	const key = computed(() => alignmentKey({
		source: comparison.comparisonSource.value,
		fileId: comparison.comparisonFileId.value,
		versionId: comparison.comparisonVersion.value?.id ?? null,
	}))
	// The fit in view is the one saved
	const saved = computed(() => comparison.aligned.value && sameFit(comparison.alignmentFit.value, savedFit.value))
	const canSave = computed(() => canEdit.value && key.value !== null && comparison.aligned.value && comparison.alignmentFit.value !== null && !saved.value)

	const reset = () => {
		canEdit.value = false
		savedFit.value = null
	}

	/**
	 * Ask for the fit saved for the pair now compared, and lay it unless the model was
	 * aligned meanwhile. An answer for a comparison since replaced is dropped.
	 *
	 * @return {Promise<void>} Settled when asked; a failure to ask is the caller's to log. Asking
	 *   having failed, Save is still offered once Align fits the pair: a save the server refuses
	 *   says so
	 */
	const load = async () => {
		reset()
		const id = fileId()
		const pair = key.value
		const model = toRaw(comparison.comparisonModel.value)
		if (!pair || !id || id === 'comparison' || isPublic() || !model) {
			return
		}
		let answer
		try {
			answer = await fetchAlignment(id, pair)
		} catch (error) {
			if (toRaw(comparison.comparisonModel.value) === model && key.value === pair) {
				canEdit.value = true
			}
			throw error
		}
		if (toRaw(comparison.comparisonModel.value) !== model || key.value !== pair) {
			return
		}
		canEdit.value = answer.canEdit
		savedFit.value = answer.alignment
		if (answer.alignment && !comparison.aligned.value) {
			// A version is in the open file's unit, and its fit follows a unit chosen since
			comparison.applyAlignment(openRoot(), { ...answer.alignment, sameUnit: pair.startsWith('version-'), openMmPerUnit: openMmPerUnit() })
			// The fit as laid in today's unit is the one saved
			savedFit.value = comparison.alignmentFit.value
			onApplied()
		}
	}

	/**
	 * Save the fit in view for this pair, replacing one saved before.
	 *
	 * @return {Promise<void>} Rejects when the server refuses or cannot be reached
	 */
	const save = async () => {
		const fit = comparison.alignmentFit.value
		if (!canSave.value || busy.value) {
			return
		}
		const sent = { matrix: [...fit.matrix], medianMm: fit.medianMm, openScale: fit.openScale }
		busy.value = true
		try {
			await saveAlignment(fileId(), key.value, sent)
			// What was sent is what is in view, whatever a round trip does to its digits
			savedFit.value = sent
		} finally {
			busy.value = false
		}
	}

	/**
	 * Forget the fit saved for this pair; the one in view stays until Align is pressed.
	 *
	 * @return {Promise<void>} Rejects when the server refuses or cannot be reached
	 */
	const forget = async () => {
		if (!canEdit.value || !key.value || busy.value) {
			return
		}
		busy.value = true
		try {
			await forgetAlignment(fileId(), key.value)
			savedFit.value = null
		} finally {
			busy.value = false
		}
	}

	return { canEdit, saved, canSave, busy, load, save, forget, reset }
}
