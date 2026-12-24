/**
 * Shared annotations and measurements: loading them, and saving each change.
 *
 * useAnnotation and useMeasurement draw and edit; this composable is the only thing that
 * talks to the server. Each note is saved on its own — add, edit, delete — so two people
 * editing the same model never overwrite each other.
 *
 * Switching models mid-save is the tricky part: a create/update/delete started against one
 * model's api must finish against that same api even if load() has since moved on to another
 * model, and a load() that's been superseded by a newer one must never draw its results or
 * touch status/canEdit. Every server call therefore runs against the api (and "generation")
 * it started with, captured once and reused for every follow-up of that same operation. An
 * item's place on its model is taken once too, when it is first saved or drawn from a stored
 * note, and every follow-up sends that place: converting again would use whatever model is
 * loaded by then, or the model's root after the gizmo or "Lay on a face" has moved it.
 *
 * Review — a note's state, its thread of replies and the people its text mentions — rides on
 * the same item: `meta.state`, `meta.resolvedBy`, `meta.resolvedAt`, `meta.replies` and
 * `meta.mentions` are what the server sent, and every change to them goes to the server first
 * and is drawn from its answer, so the panel never shows a state the server did not accept.
 */

import { computed, reactive, ref, readonly, toRaw } from 'vue'
import { pointToScene, sceneToModel, toPlain } from '../utils/noteSpace.js'
import { logger } from '../utils/logger.js'
import { expandMentions, markerLook } from '../utils/noteReview.js'

export const TEXT_SAVE_DEBOUNCE_MS = 600

/**
 * Save states of a note whose last change the server does not have: the save failed, or
 * somebody else has deleted the note, or changed its text
 */
const NOT_SAVED = ['failed', 'gone', 'conflict']
/** Those that wait for the person to choose: until then nothing is sent for the note */
const UNDECIDED = ['gone', 'conflict']

/** How long a model's notes wait for it to be ready (a scan's saved up) before they are drawn. */
export const READY_WAIT_MS = 10000

/**
 * @param {Promise<void>} promise - what to wait for; a rejection counts as settled
 * @param {number} ms - the longest wait
 * @return {Promise<void>} settles when `promise` does, or after `ms`
 */
function waitAtMost(promise, ms) {
	let timer
	return Promise.race([
		Promise.resolve(promise).catch(() => {}),
		new Promise((resolve) => { timer = setTimeout(resolve, ms) }),
	]).finally(() => clearTimeout(timer))
}

const fallbackT = (_app, text, vars = {}) => text.replace(/{(\w+)}/g, (_, k) => String(vars[k] ?? ''))

/**
 * @param {object} deps
 * @param {object} deps.annotation - the useAnnotation() instance
 * @param {object} deps.measurement - the useMeasurement() instance
 * @param {Function} deps.getModelRoot - returns the loaded model's root, or null
 * @param {Function} [deps.notify] - receives { type, title, message } toasts
 * @param {Function} [deps.t] - Nextcloud's translate function
 * @return {object} the shared-notes controller
 */
export function useSharedNotes({ annotation, measurement, getModelRoot, notify = () => {}, t = fallbackT }) {
	const status = ref('idle')
	const canEdit = ref(false)
	// Whether resolved notes' markers are drawn (dimmed) rather than hidden
	const showResolved = ref(false)
	let api = null
	let generation = 0
	const textTimers = new Map()
	// The api, load generation and model root each item was created or loaded under, and its
	// place on that model (`where`, in model space), so a follow-up save/delete always targets
	// the model it belongs to, with the place it had, even after load() moves on to another
	// model or the model root is moved.
	const itemApi = new WeakMap()
	// The list entries the tools write to. The panel is handed `readonly()` views of them, and a
	// write through one is dropped without a word, so what the panel passes back is looked up
	// here before anything is changed on it. Keyed by the plain object underneath both.
	const liveItems = new WeakMap()
	const track = (item) => {
		liveItems.set(toRaw(item), item)
		return item
	}
	const live = (item) => liveItems.get(toRaw(item)) ?? item

	/**
	 * @param {object} context - the api, generation, root and place an item was made with
	 * @return {object} its itemApi entry, with how its text saves stand: the text the server
	 *   is known to have, the one being sent, those sent whose answer has not come, which
	 *   save is the latest, and the one sent as the page was put away
	 */
	const recordOf = (context) => ({ serverText: undefined, sending: null, sent: new Set(), turn: 0, saving: null, again: false, leaving: null, ...context })

	const tools = { annotation, measurement }

	// A note's text keeps the id of anyone it mentions; its label in the scene shows their name
	annotation.setLabelFormatter?.((item) => expandMentions(item.text, item.meta?.mentions))

	// The one note pointed at (by a link to it), whose marker is drawn though it is resolved
	let pointedAt = null

	/** Draw a note's marker as its state asks: hidden once resolved, unless resolved notes are shown. */
	const applyLook = (kind, item) => tools[kind].setMarkerLook?.(item.id, markerLook(item, showResolved.value || item.id === pointedAt))

	/**
	 * Take what the server says about a note's review: its state and who resolved it, its
	 * thread, and the names of the people its text mentions.
	 *
	 * @param {object} item - the reactive list entry
	 * @param {object} note - a note as the API returns it
	 */
	const applyReview = (item, note) => {
		item.meta.state = note.state === 'resolved' ? 'resolved' : 'open'
		item.meta.resolvedBy = note.resolvedBy ?? null
		item.meta.resolvedAt = note.resolvedAt ?? null
		item.meta.replies = Array.isArray(note.replies) ? note.replies : []
		item.meta.mentions = isNames(note.mentions) ? note.mentions : {}
	}

	/** @param {*} value - written id => display name, as the server sends it; an empty one arrives as a list */
	const isNames = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

	const isCurrent = (gen) => gen === generation

	/**
	 * The server's type for an item: the measurement tool keeps distances, angles and
	 * diameters, and an angle or a diameter is stored as a type of its own. A viewer from
	 * before angles lists only the types it knows, so it skips an angle rather than draw it
	 * as a distance between its first two points, and one from before diameters skips those.
	 * @param {'annotation'|'measurement'} kind - the tool the item belongs to
	 * @param {object} item - the reactive list entry
	 * @return {'annotation'|'measurement'|'angle'|'diameter'} the note type
	 */
	const noteType = (kind, item) => (kind === 'measurement' && ['angle', 'diameter'].includes(item.type) ? item.type : kind)

	/**
	 * @param {'annotation'|'measurement'} kind - the note kind
	 * @param {object} item - the reactive list entry
	 * @param {?THREE.Object3D} [root] - the model root to convert through; defaults to the
	 *   model loaded right now. Used once per item, for its place (placeOf); follow-ups send
	 *   that place.
	 * @return {object} the payload to send to the notes API
	 */
	const payloadFor = (kind, item, root = getModelRoot()) => {
		const toModel = (p) => (root ? sceneToModel(p, root) : toPlain(p))
		if (kind === 'annotation') {
			return { space: 'model', point: toModel(item.point), text: item.text }
		}
		if (item.type === 'angle') {
			// Point, corner, point: the corner is the middle one
			return { space: 'model', points: [toModel(item.point1), toModel(item.vertex), toModel(item.point2)] }
		}
		if (item.type === 'diameter') {
			// Three points of its circle, the first two opposite each other
			return { space: 'model', points: [toModel(item.point1), toModel(item.point2), toModel(item.point3)] }
		}
		return { space: 'model', points: [toModel(item.point1), toModel(item.point2)] }
	}

	/**
	 * Where an item is on its model, without its text: the payload's points, in model space.
	 * Taken once, when the item is first saved or drawn from a stored note, and sent with
	 * every later save. The model root can move after that (the transform gizmo, Reset,
	 * Print check's "Lay on a face", a scan's "Which way is up"); the drawn item follows it
	 * once the tools next look, so a save never depends on its marker having caught up.
	 *
	 * @param {'annotation'|'measurement'} kind - the note kind
	 * @param {object} item - the reactive list entry
	 * @param {?THREE.Object3D} root - the model root the item was drawn on
	 * @return {object} `{ space: 'model', point }` or `{ space: 'model', points }`
	 */
	const placeOf = (kind, item, root) => {
		const where = payloadFor(kind, item, root)
		delete where.text
		return where
	}

	/**
	 * The payload for a save of an item: where it was taken or stored, with its text now.
	 *
	 * @param {'annotation'|'measurement'} kind - the note kind
	 * @param {object} item - the reactive list entry
	 * @param {object} where - from placeOf, or the stored note's own points
	 * @return {object} the payload to send to the notes API
	 */
	const payloadAt = (kind, item, where) => (kind === 'annotation' ? { ...where, text: item.text } : { ...where })

	const listed = () => [...(annotation.annotations?.value ?? []), ...(measurement.measurements?.value ?? [])].filter((item) => !item.meta?.deleted)
	const couldNotSave = (item) => NOT_SAVED.includes(item.meta?.saveState)

	// Whether leaving now would lose a note: one that could not be saved, or one the server
	// has yet to answer for
	const hasUnsaved = computed(() => listed().some((item) => couldNotSave(item) || (item.meta?.saveState === 'saving' && item.meta.noteId === null)))

	/**
	 * What is said once a note is saved or gone: of all of them, so a note that could not be
	 * saved is not hidden by the next one that could.
	 *
	 * @param {number} gen - the load the note belongs to
	 */
	const settleStatus = (gen) => {
		if (isCurrent(gen)) {
			status.value = listed().some(couldNotSave) ? 'error' : 'saved'
		}
	}

	const failed = (item, title, gen, { state = 'failed', message = t('threedviewer', 'Use Retry in the panel to try again.') } = {}) => {
		item.meta.saveState = state
		if (!isCurrent(gen)) {
			// Its card is gone with its file, and nothing will send the text again: what was
			// typed is said along with why, until it is dismissed, so it can be kept
			if (UNDECIDED.includes(state)) {
				notify({ type: 'error', title, message: `${message}\n${expandMentions(item.text, item.meta.mentions)}`, timeout: 0 })
			}
			return
		}
		status.value = 'error'
		notify({ type: 'error', title, message })
	}

	const isMissing = (error) => error?.response?.status === 404
	// The note as it is, from an edit refused because somebody else had changed its text; or null
	const changedNote = (error) => {
		const data = error?.response?.status === 409 ? error.response.data : null
		return data?.code === 'note_changed' && typeof data.note?.payload?.text === 'string' ? data.note : null
	}

	const remove = async (item) => {
		const { api: opApi, gen } = itemApi.get(item) ?? { api, gen: generation }
		try {
			await opApi.remove(item.meta.noteId)
		} catch (error) {
			if (isMissing(error)) {
				// Somebody else was quicker: it is deleted, as was asked
				return
			}
			logger.warn('useSharedNotes', 'Note delete failed', { error: error?.message })
			if (!isCurrent(gen)) return
			notify({
				type: 'error',
				title: t('threedviewer', 'Note not deleted'),
				message: t('threedviewer', 'It will reappear when the model is opened again.'),
			})
		}
	}

	// Whether a text can be sent for a note: there is one on the server, as far as is known
	const canSend = (item) => !item.meta.deleted && item.meta.noteId !== null && !UNDECIDED.includes(item.meta.saveState)

	/**
	 * Send a note's text as it is now, with the one it started from: the last the server is
	 * known to have. A server that has another since refuses it, and both are kept for the
	 * person to choose from.
	 *
	 * @param {object} item - the reactive list entry
	 * @param {object} record - its itemApi entry
	 * @param {boolean} [leaving] - the page is closing
	 */
	const sendText = async (item, record, leaving = false) => {
		const { api: opApi, gen, where } = record
		const text = item.text
		// Newer typing than a save still under way, with no time left to wait for it: whether
		// that one was taken is not known, so neither is what this one starts from
		const baseText = record.sending !== null && record.sending !== text ? undefined : record.serverText
		const turn = ++record.turn
		record.sending = text
		record.sent.add(text)
		if (isCurrent(gen)) {
			status.value = 'saving'
		}
		try {
			const saved = await opApi.update(item.meta.noteId, payloadAt('annotation', item, where), { baseText, leaving })
			// One sent after it, as the page was put away, has the last word
			if (turn !== record.turn) {
				return
			}
			record.serverText = text
			record.sent.clear()
			item.meta.saveState = 'saved'
			// The names of whoever the text now mentions, for the label in the scene
			if (isNames(saved?.mentions) && Object.keys(saved.mentions).length > 0) {
				item.meta.mentions = { ...item.meta.mentions, ...saved.mentions }
				annotation.refreshAnnotationLabel?.(item.id)
			}
			settleStatus(gen)
		} catch (error) {
			if (turn !== record.turn) {
				return
			}
			if (item.meta.deleted) {
				// Nothing left to save, and nothing else will say so
				settleStatus(gen)
				return
			}
			const theirs = changedNote(error)
			if (theirs && record.sent.has(theirs.payload.text)) {
				// Not somebody else's: an earlier save from here, whose answer never came
				record.serverText = theirs.payload.text
				record.sent.clear()
				record.again = true
				return
			}
			logger.warn('useSharedNotes', 'Note update failed', { error: error?.message })
			if (theirs) {
				record.serverText = theirs.payload.text
				item.meta.theirs = { text: theirs.payload.text, mentions: isNames(theirs.mentions) ? theirs.mentions : {} }
				failed(item, t('threedviewer', 'Change not saved'), gen, { state: 'conflict', message: t('threedviewer', 'Somebody else has changed this note, so your change was not saved.') })
			} else if (isMissing(error)) {
				failed(item, t('threedviewer', 'Change not saved'), gen, { state: 'gone', message: t('threedviewer', 'This note has been deleted, so your change was not saved.') })
			} else {
				failed(item, t('threedviewer', 'Change not saved'), gen)
			}
		} finally {
			if (turn === record.turn) {
				record.sending = null
			}
		}
	}

	// One save of a note at a time, each from what the last one left on the server: sent side
	// by side, a person's own saves would look like somebody else's to each other
	const saveText = (item) => {
		clearTimeout(textTimers.get(item.id)?.timer)
		textTimers.delete(item.id)
		const record = itemApi.get(item)
		if (!canSend(item)) {
			return Promise.resolve()
		}
		if (!record?.where) {
			// Every saved note has its place recorded; converting its marker now could move it
			logger.warn('useSharedNotes', 'Text not saved: the note has no recorded place', { noteId: item.meta.noteId })
			return Promise.resolve()
		}
		record.again = true
		record.saving ??= (async () => {
			while (record.again && canSend(item)) {
				if (record.leaving) {
					// The page was only hidden, not closed
					await record.leaving
					continue
				}
				record.again = false
				await sendText(item, record)
			}
		})().finally(() => { record.saving = null })
		return record.saving
	}

	const scheduleText = (item) => {
		clearTimeout(textTimers.get(item.id)?.timer)
		const timer = setTimeout(() => { saveText(item) }, TEXT_SAVE_DEBOUNCE_MS)
		textTimers.set(item.id, { timer, item })
	}

	/** Send pending text edits against the api they were typed under, before load() moves on. */
	const flushPendingBeforeSwitch = () => {
		const pending = [...textTimers.values()]
		for (const { timer, item } of pending) {
			clearTimeout(timer)
			saveText(item)
		}
	}

	const create = async (kind, item) => {
		// A retry reuses the api/generation/root the item was first created under; a brand-new
		// item captures them now, from whatever is current.
		const existing = itemApi.get(item)
		const opApi = existing ? existing.api : api
		const gen = existing ? existing.gen : generation
		const root = existing ? existing.root : getModelRoot()
		// Where it was taken, on the model as it was then: a retry after the model moved
		// sends the same place
		const where = existing?.where ?? placeOf(kind, item, root)
		if (!existing?.where) {
			itemApi.set(item, recordOf({ api: opApi, gen, root, where }))
		}
		item.meta.saveState = 'saving'
		if (isCurrent(gen)) status.value = 'saving'
		const sent = kind === 'annotation' ? item.text : null
		try {
			const note = await opApi.create(noteType(kind, item), payloadAt(kind, item, where))
			item.meta.noteId = note.id
			itemApi.get(item).serverText = sent ?? undefined
			item.meta.author = note.author ?? null
			applyReview(item, note)
			item.meta.saveState = 'saved'
			settleStatus(gen)
			if (item.meta.deleted) {
				await remove(item)
				return
			}
			if (kind === 'annotation' && item.text !== sent) {
				scheduleText(item)
			}
		} catch (error) {
			logger.warn('useSharedNotes', 'Note save failed', { type: noteType(kind, item), error: error?.message })
			if (item.meta.deleted) {
				settleStatus(gen)
				return
			}
			failed(item, t('threedviewer', 'Note not saved'), gen)
		}
	}

	const hooksFor = (kind) => ({
		added(item) {
			track(item)
			if (!canEdit.value) {
				item.meta.saveState = 'local'
				// Saved later if the list says this person may edit (load()): through the file,
				// model and place it was taken on, whatever opens or turns before then
				const root = getModelRoot()
				itemApi.set(item, recordOf({ api, gen: generation, root, where: placeOf(kind, item, root) }))
				return
			}
			create(kind, item)
		},
		changed(item) {
			if (!canEdit.value || ['local', 'private'].includes(item.meta.saveState)) {
				return
			}
			// Still being created: create() sends the latest text once the id arrives.
			if (!canSend(item)) {
				return
			}
			scheduleText(item)
		},
		deleted(item) {
			item.meta.deleted = true
			clearTimeout(textTimers.get(item.id)?.timer)
			textTimers.delete(item.id)
			if (!canEdit.value) {
				return
			}
			if (status.value === 'error') settleStatus(generation)
			if (item.meta.noteId === null || item.meta.saveState === 'gone') {
				// A note still saving is removed by create() once its id comes back.
				return
			}
			remove(item)
		},
	})

	annotation.setNoteHooks(hooksFor('annotation'))
	measurement.setNoteHooks(hooksFor('measurement'))

	const place = (note, root, saveState, notesApi, gen) => {
		const meta = {
			noteId: typeof note.id === 'number' ? note.id : null,
			author: note.author ?? null,
			saveState,
			state: note.state === 'resolved' ? 'resolved' : 'open',
			resolvedBy: note.resolvedBy ?? null,
			resolvedAt: note.resolvedAt ?? null,
			replies: Array.isArray(note.replies) ? note.replies : [],
			mentions: isNames(note.mentions) ? note.mentions : {},
		}
		const { payload } = note
		// A stored note in model space is where it says; a pre-3.6 one in scene space is
		// converted through the model it is drawn on, now, or kept as it is with no model
		const asStored = (kind, space) => (kind === 'annotation' ? { space, point: toPlain(payload.point) } : { space, points: payload.points.map(toPlain) })
		// From the stored points, not the drawn ones: in Exploded view a note is drawn on its
		// part where the part now is
		const storedAt = (kind) => {
			if (payload.space === 'model') return asStored(kind, 'model')
			if (!root) return asStored(kind, 'scene')
			const toModel = (p) => sceneToModel(p, root)
			return kind === 'annotation' ? { space: 'model', point: toModel(payload.point) } : { space: 'model', points: payload.points.map(toModel) }
		}
		if (note.type === 'annotation') {
			const item = track(annotation.addAnnotationFromNote(pointToScene(payload.point, payload.space, root), payload.text, meta))
			itemApi.set(item, recordOf({ api: notesApi, gen, root, where: storedAt('annotation'), serverText: payload.text }))
			applyLook('annotation', item)
			if (payload.space === 'scene' && saveState === 'saved' && root) {
				// A migrated pre-3.6 annotation: save it back in model space, once. Uses the
				// api and root this load started with, not whatever load() may have moved on
				// to since.
				notesApi.update(meta.noteId, payloadAt('annotation', item, itemApi.get(item).where)).catch((error) => {
					logger.warn('useSharedNotes', 'Legacy note conversion failed; retried on next open', { error: error?.message })
				})
			}
		} else if (note.type === 'measurement') {
			const item = track(measurement.addMeasurementFromNote(
				pointToScene(payload.points[0], payload.space, root),
				pointToScene(payload.points[1], payload.space, root),
				meta,
			))
			itemApi.set(item, recordOf({ api: notesApi, gen, root, where: storedAt('measurement') }))
			applyLook('measurement', item)
		} else if (note.type === 'angle') {
			const item = track(measurement.addAngleFromNote(
				pointToScene(payload.points[0], payload.space, root),
				pointToScene(payload.points[1], payload.space, root),
				pointToScene(payload.points[2], payload.space, root),
				meta,
			))
			itemApi.set(item, recordOf({ api: notesApi, gen, root, where: storedAt('measurement') }))
			applyLook('measurement', item)
		} else if (note.type === 'diameter') {
			const item = track(measurement.addDiameterFromNote(payload.points.map((point) => pointToScene(point, payload.space, root)), meta))
			itemApi.set(item, recordOf({ api: notesApi, gen, root, where: storedAt('measurement') }))
			applyLook('measurement', item)
		}
	}

	/**
	 * Another file is being opened, or the viewer is going: its notes go now, not when the next file's have loaded.
	 * A text edit still waiting is sent to the file it was typed on; what answers for the
	 * file being left from now on (a list still on its way, a save that fails) neither
	 * draws on the next one nor speaks for it. Only a text refused because of what somebody
	 * else did to its note is still told of: it is kept nowhere else.
	 *
	 * @return {number} the generation the next notes belong to
	 */
	const leave = () => {
		const gen = ++generation
		// Save pending edits against the model being left, then stop tracking them locally.
		flushPendingBeforeSwitch()
		// Silent: these belong to the previous model and must not be deleted on the server.
		annotation.clearAllAnnotations({ silent: true })
		measurement.clearAllMeasurements({ silent: true })
		canEdit.value = false
		annotation.setCanAdd(false)
		// Nothing to say until the next file's notes are asked for: that file may not open
		status.value = 'idle'
		return gen
	}

	/**
	 * Show the notes of the model just opened, after leave(): the list is asked for at once.
	 *
	 * @param {object} notesApi - the notes API of the model just opened
	 * @param {object} [options] - options
	 * @param {Promise<void>} [options.ready] - settles once the model is where it will stay
	 *   (a scan turned by its saved up): notes are drawn through it as it is then, or after
	 *   READY_WAIT_MS if it has not settled; a later turn moves them with the model root
	 * @return {Promise<void>}
	 */
	const load = async (notesApi, { ready = null } = {}) => {
		const gen = leave()
		api = notesApi
		status.value = 'loading'

		let data
		try {
			[data] = await Promise.all([notesApi.list(), ready ? waitAtMost(ready, READY_WAIT_MS) : null])
		} catch (error) {
			logger.warn('useSharedNotes', 'Loading notes failed', { error: error?.message })
			if (!isCurrent(gen)) return
			status.value = 'error'
			notify({
				type: 'error',
				title: t('threedviewer', 'Notes not loaded'),
				message: t('threedviewer', 'Shared annotations and measurements could not be loaded.'),
			})
			return
		}

		// A newer load() has since taken over; drawing this one's results would put the
		// previous model's notes onto the current one.
		if (!isCurrent(gen)) return

		canEdit.value = data.canEdit
		annotation.setCanAdd(data.canEdit)
		const root = getModelRoot()
		for (const note of data.notes) place(note, root, data.canEdit ? 'saved' : 'shared', notesApi, gen)
		for (const note of data.private) place(note, root, 'private', notesApi, gen)
		status.value = data.canEdit ? 'saved' : 'readonly'
		if (data.canEdit) {
			// Measure stays on across a switch, so a distance or angle can be taken before the
			// list said whether this person may edit: it waited, and is saved now
			for (const kind of ['annotation', 'measurement']) {
				const list = kind === 'annotation' ? annotation.annotations?.value : measurement.measurements?.value
				for (const entry of [...(list ?? [])]) {
					const item = live(entry)
					if (item.meta?.saveState === 'local' && item.meta.noteId === null && !item.meta.deleted) {
						create(kind, item)
					}
				}
			}
		}
	}

	const retry = async (kind, view) => {
		// The panel passes a read-only view: the save must change the note itself, or a retry
		// that succeeds leaves it unsaved and the next one creates it again
		const item = live(view)
		if (item.meta.saveState === 'saving') {
			// Already in flight; retrying now would send a duplicate create.
			return
		}
		if (item.meta.noteId === null) {
			await create(kind, item)
		} else if (kind === 'annotation') {
			// Its text again; a saved measurement has nothing more to send
			await saveText(item)
		}
	}

	const discard = (kind, item) => {
		const tool = tools[kind]
		if (kind === 'annotation') {
			tool.deleteAnnotation(item.id, { silent: true })
		} else {
			tool.deleteMeasurement(item.id, { silent: true })
		}
		settleStatus(generation)
	}

	/**
	 * Save a note somebody else has deleted as a new one: its place and its text now, by
	 * whoever saves it. Its thread went with the note it was under.
	 *
	 * @param {'annotation'|'measurement'} kind - the tool the note belongs to
	 * @param {object} view - the list entry, or the panel's read-only view of it
	 * @return {Promise<void>}
	 */
	const saveAsNew = async (kind, view) => {
		const item = live(view)
		if (item.meta.saveState !== 'gone') {
			return
		}
		item.meta.noteId = null
		item.meta.author = null
		applyReview(item, {})
		await create(kind, item)
	}

	/**
	 * Of two texts for one note, the person's own: it replaces what somebody else wrote,
	 * which they have now seen.
	 *
	 * @param {object} view - the list entry, or the panel's read-only view of it
	 * @return {Promise<void>}
	 */
	const keepMine = async (view) => {
		const item = live(view)
		if (item.meta.saveState !== 'conflict') {
			return
		}
		item.meta.theirs = null
		item.meta.saveState = 'saving'
		await saveText(item)
	}

	/**
	 * Of two texts for one note, somebody else's: it is on the server already.
	 *
	 * @param {object} view - the list entry, or the panel's read-only view of it
	 */
	const useTheirs = (view) => {
		const item = live(view)
		if (item.meta.saveState !== 'conflict') {
			return
		}
		const { text, mentions } = item.meta.theirs
		item.meta.theirs = null
		item.meta.mentions = { ...item.meta.mentions, ...mentions }
		item.meta.saveState = 'saved'
		annotation.updateAnnotationText(item.id, text, { silent: true })
		settleStatus(generation)
	}

	/** Send pending text edits as the page closes, in requests that outlive it. */
	const sendWaiting = () => {
		const waiting = [...textTimers.values()]
		waiting.forEach(({ timer }) => clearTimeout(timer))
		textTimers.clear()
		// And what is under way: a page takes its open requests with it
		const underWay = listed().map(live).filter((item) => (itemApi.get(item)?.sending ?? null) !== null)
		for (const item of new Set([...waiting.map((pending) => pending.item), ...underWay])) {
			const record = itemApi.get(item)
			// A page that closes is hidden first, then put away: the text may have gone already
			if (!canSend(item) || !record?.where || (record.leaving && record.sending === item.text)) {
				continue
			}
			record.again = false
			const sent = sendText(item, record, true).then(() => {
				if (record.leaving === sent) {
					record.leaving = null
				}
				// Refused for an earlier save from here, or typed on since: the page is still open
				if (record.again) {
					saveText(item)
				}
			})
			record.leaving = sent
		}
	}

	const applyLooks = (wanted = () => true) => {
		for (const item of (annotation.annotations?.value ?? []).filter(wanted)) applyLook('annotation', item)
		for (const item of (measurement.measurements?.value ?? []).filter(wanted)) applyLook('measurement', item)
	}

	/**
	 * Draw every resolved note's marker, or hide them.
	 *
	 * @param {boolean} value - whether resolved notes' markers are shown (dimmed)
	 */
	const setShowResolved = (value) => {
		showResolved.value = value === true
		applyLooks()
	}

	/**
	 * Point at one note, so its marker shows where it is even if it is resolved.
	 *
	 * @param {?string} id - the list entry's id; null for none
	 */
	const pointAt = (id) => {
		const was = pointedAt
		pointedAt = id
		applyLooks((item) => item.id === was || item.id === id)
	}

	// What is being written in each note's thread, by the plain entry. Kept here because the
	// panel, and the thread with it, goes when it is closed or another tool is turned on.
	const threadDrafts = new WeakMap()
	/**
	 * @param {object} view - the list entry, or the panel's read-only view of it
	 * @return {{text: string, editingId: ?number, editText: string}} the reply being written,
	 *   and the one being edited, to change in place
	 */
	const threadDraft = (view) => {
		const key = toRaw(live(view))
		if (!threadDrafts.has(key)) {
			threadDrafts.set(key, reactive({ text: '', editingId: null, editText: '' }))
		}
		return threadDrafts.get(key)
	}

	/** The api and generation a note's follow-ups run against: the model it was loaded or made on. */
	const contextOf = (item) => itemApi.get(item) ?? { api, gen: generation }

	// Resolving, replying and looking up people are loaded the first time one is used: only
	// someone who opens a note's thread ever does, and none of it is needed to draw the notes.
	let actions = null
	const reviewActions = () => {
		actions ??= import('./noteReviewActions.js').then((module) => module.createReviewActions({
			contextOf, isCurrent, applyReview, applyLook, notify, t,
		})).catch((error) => {
			// A chunk that failed to load is tried again the next time, not remembered as failed
			actions = null
			throw error
		})
		return actions
	}
	// What the panel passes in is a read-only view of the note; what is changed is the note itself
	const viaActions = (name, itemAt) => async (...args) => {
		args[itemAt] = live(args[itemAt])
		return (await reviewActions())[name](...args)
	}

	/**
	 * Remember who an id in a note's text stands for, so its label in the scene can name them.
	 *
	 * @param {object} item - the reactive list entry
	 * @param {object} names - id => display name
	 */
	const learnMentions = (item, names) => {
		const entry = live(item)
		entry.meta.mentions = { ...entry.meta.mentions, ...names }
		annotation.refreshAnnotationLabel?.(entry.id)
	}

	/**
	 * Where a note is on its model, as it was taken or stored, whatever its marker has done
	 * since. Null for an entry shared notes do not know.
	 *
	 * @param {object} view - a list entry, or the panel's read-only view of one
	 * @return {?object} `{ space: 'model', point }` or `{ space: 'model', points }`
	 */
	const placeOnModel = (view) => itemApi.get(live(view))?.where ?? null

	return {
		status: readonly(status),
		canEdit: readonly(canEdit),
		hasUnsaved,
		showResolved: readonly(showResolved),
		setShowResolved,
		pointAt,
		// Each resolves with whether the server accepted it; see noteReviewActions.js
		setState: viaActions('setState', 1),
		addReply: viaActions('addReply', 0),
		updateReply: viaActions('updateReply', 0),
		removeReply: viaActions('removeReply', 0),
		findPeople: viaActions('findPeople', 0),
		learnMentions,
		threadDraft,
		load,
		retry,
		saveAsNew,
		keepMine,
		useTheirs,
		discard,
		sendWaiting,
		placeOnModel,
		leave,
	}
}
