/**
 * The one note the panel and the scene both point at: the note a link named. Its card is
 * highlighted, and its marker is drawn though the note is resolved, until the person turns
 * to another note or to another tool.
 */

import { computed, nextTick, ref, watch } from 'vue'
import { matchesFilter } from '../utils/noteReview.js'

/**
 * @param {object} deps - what the viewer lends
 * @param {object} deps.annotation - the useAnnotation() instance
 * @param {object} deps.measurement - the useMeasurement() instance
 * @param {object} deps.sharedNotes - the useSharedNotes() instance
 * @param {import('vue').Ref<string>} deps.filter - the notes list's filter
 * @param {() => ?HTMLElement} deps.container - what the panels are drawn in
 * @return {object}
 */
export function useNoteFocus({ annotation, measurement, sharedNotes, filter, container }) {
	// By the entry's own id: a note not saved yet has no other
	const highlightedId = ref(null)
	// While a note link has a panel open for reading, a click on the model places nothing
	// until the user asks to add notes
	const placementHeld = ref(false)

	const listed = () => [...annotation.annotations.value, ...measurement.measurements.value]

	// The highlighted note's shared id, which a link to this view names
	const highlightedNoteId = computed(() => listed().find((item) => item.id === highlightedId.value)?.meta?.noteId ?? null)

	const isHighlighted = (item) => highlightedId.value !== null && item.id === highlightedId.value

	const end = () => {
		highlightedId.value = null
		placementHeld.value = false
	}

	watch(highlightedId, (id) => sharedNotes.pointAt(id), { flush: 'sync' })
	// However a panel closes, what a link marked in it ends with it
	watch(() => annotation.isActive.value || measurement.isActive.value, (active) => { if (!active) { end() } })

	// Working on another note ends the highlight a link gave one
	const onCardClick = (item) => {
		if (!isHighlighted(item)) { highlightedId.value = null }
	}

	const cardOf = (item) => container()?.querySelector(`[data-item-id="${item.id}"]`)

	/**
	 * Open the panel a link's note is listed in, on that note: highlighted and focused. A
	 * note that has been deleted, or isn't shared, is skipped: the link still opens the view.
	 *
	 * @param {number} noteId - the shared note's id
	 */
	const focusLinked = async (noteId) => {
		const item = listed().find((entry) => entry.meta?.noteId === noteId)
		if (!item) { return }
		// One tool takes clicks at a time
		const wanted = annotation.annotations.value.includes(item)
		if (annotation.isActive.value !== wanted) { annotation.toggleAnnotation() }
		if (measurement.isActive.value === wanted) { measurement.toggleMeasurement() }
		// The note a link names is shown even if the filter would hide it
		if (!matchesFilter(item, filter.value)) { filter.value = 'all' }
		highlightedId.value = item.id
		placementHeld.value = true
		await nextTick()
		const card = cardOf(item)
		card?.scrollIntoView?.({ block: 'nearest' })
		card?.focus()
	}

	return { highlightedNoteId, placementHeld, isHighlighted, end, onCardClick, focusLinked }
}
