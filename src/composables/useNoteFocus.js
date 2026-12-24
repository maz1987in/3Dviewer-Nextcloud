/**
 * The one note the panel and the scene both point at: the note a link named, whose marker
 * was clicked, or that was asked to be shown on the model. Its card is highlighted, and its
 * marker is drawn though the note is resolved, until the person turns to another note or to
 * another tool.
 */

import { computed, nextTick, ref, watch } from 'vue'
import { noteAt } from '../utils/markerPick.js'
import { matchesFilter } from '../utils/noteReview.js'

/** How many frames a new note's field may take to appear: it is loaded when first needed */
const FIELD_FRAMES = 60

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

	// Bring a note's card into view, though the filter would hide it
	const reveal = async (item) => {
		if (!matchesFilter(item, filter.value)) { filter.value = 'all' }
		await nextTick()
		const card = cardOf(item)
		card?.scrollIntoView?.({ block: 'nearest' })
		return card
	}

	/**
	 * A note just placed: its field is ready to be written in, its stand-in text selected so
	 * typing replaces it. A finger gets no field: the keyboard would cover the model.
	 *
	 * @param {object} item - the list entry
	 * @param {boolean} touch - whether a finger placed it
	 */
	const startWriting = async (item, touch) => {
		highlightedId.value = null
		const card = await reveal(item)
		if (touch || !annotation.annotations.value.includes(item)) { return }
		for (let frame = 0; frame < FIELD_FRAMES && card?.isConnected; frame++) {
			const field = card.querySelector('.annotation-text-input')
			if (field) {
				field.focus()
				field.select()
				return
			}
			await new Promise((resolve) => { requestAnimationFrame(resolve) })
		}
	}

	/**
	 * A click on the model while a tool is on. On an annotation's marker it opens that note;
	 * elsewhere it places what the tool places. Measuring takes every click: the corner one
	 * distance ends at is where the next begins.
	 *
	 * @param {MouseEvent} event - the click
	 * @param {import('three').Camera} camera - what the model is seen through
	 * @param {boolean} [touch] - whether a finger made the click
	 */
	const onModelClick = async (event, camera, touch = false) => {
		const tool = [measurement, annotation].find(({ isActive }) => isActive.value)
		const clicked = tool === annotation ? noteAt(annotation.annotations.value, event, camera, touch) : null
		if (clicked) {
			highlightedId.value = clicked.id
			const card = await reveal(clicked)
			card?.focus({ preventScroll: true })
			return
		}
		if (!tool || placementHeld.value) { return }
		const before = listed().map(({ id }) => id)
		tool.handleClick(event, camera, touch)
		const placed = listed().find(({ id }) => !before.includes(id))
		if (placed) { await startWriting(placed, touch) }
	}

	/**
	 * Highlight a note that is about to be shown on the model.
	 *
	 * @param {object} item - the list entry
	 * @return {import('three').Vector3} where to look: a distance in its middle, an angle at
	 *   its corner
	 */
	const highlightForView = (item) => {
		highlightedId.value = item.id
		return (item.point ?? item.vertex ?? item.point1.clone().add(item.point2).multiplyScalar(0.5)).clone()
	}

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
		highlightedId.value = item.id
		placementHeld.value = true
		const card = await reveal(item)
		card?.focus()
	}

	return { highlightedNoteId, placementHeld, isHighlighted, end, onCardClick, onModelClick, highlightForView, focusLinked }
}
