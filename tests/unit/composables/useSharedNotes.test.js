const THREE = require('three')
const { reactive, readonly } = require('vue')
const { useSharedNotes, TEXT_SAVE_DEBOUNCE_MS, READY_WAIT_MS } = require('../../../src/composables/useSharedNotes.js')

/*
 * Stand-ins for useAnnotation / useMeasurement that behave like the real list: items
 * live in a reactive array, hooks fire on user actions, and the note entry points and
 * `silent` options never fire hooks.
 */
function fakeTool(kind) {
	let hooks = {}
	let seq = 0
	const items = reactive([])
	const make = (fields, meta) => {
		items.push({ id: `${kind}-${++seq}`, ...fields, meta: meta ?? { noteId: null, author: null, saveState: 'new' } })
		return items[items.length - 1]
	}
	const remove = (id, { silent = false } = {}) => {
		const i = items.findIndex(x => x.id === id)
		if (i === -1) return
		if (!silent) hooks.deleted?.(items[i])
		items.splice(i, 1)
	}
	return {
		items,
		canAdd: true,
		setCanAdd(v) { this.canAdd = v },
		setNoteHooks: (h) => { hooks = h },
		addAnnotationFromNote: (point, text, meta) => make({ point, text }, meta),
		addMeasurementFromNote: (p1, p2, meta) => make({ type: 'distance', point1: p1, point2: p2 }, meta),
		addAngleFromNote: (p1, vertex, p2, meta) => make({ type: 'angle', point1: p1, vertex, point2: p2 }, meta),
		addDiameterFromNote: ([point1, point2, point3], meta) => make({ type: 'diameter', point1, point2, point3 }, meta),
		userAdd: (fields) => { const item = make(fields); hooks.added?.(item); return item },
		userEditText: (item, text) => { item.text = text; hooks.changed?.(item) },
		deleteAnnotation: remove,
		deleteMeasurement: remove,
		// Read-only views, as the real tools hand out: an entry read from one is not the entry itself
		annotations: { value: readonly(items) },
		measurements: { value: readonly(items) },
		looks: new Map(),
		setMarkerLook(id, look) { this.looks.set(id, look) },
		setLabelFormatter(fn) { this.labelFormatter = fn },
		updateAnnotationText: (id, text) => { items.find(x => x.id === id).text = text },
		refreshAnnotationLabel: jest.fn(),
		userDelete: (item) => remove(item.id),
		clearAllAnnotations: ({ silent = false } = {}) => { [...items].forEach(i => remove(i.id, { silent })) },
		clearAllMeasurements: ({ silent = false } = {}) => { [...items].forEach(i => remove(i.id, { silent })) },
	}
}

function fakeApi(overrides = {}) {
	let next = 100
	return {
		readOnly: false,
		list: jest.fn().mockResolvedValue({ canEdit: true, notes: [], private: [] }),
		create: jest.fn().mockImplementation(async () => ({ id: next++, author: { uid: 'alice', displayName: 'Alice' } })),
		update: jest.fn().mockResolvedValue({}),
		remove: jest.fn().mockResolvedValue(undefined),
		...overrides,
	}
}

function setup() {
	const annotation = fakeTool('a')
	const measurement = fakeTool('m')
	const notify = jest.fn()
	const root = new THREE.Group()
	root.position.set(10, 0, 0)
	const notes = useSharedNotes({ annotation, measurement, getModelRoot: () => root, notify })
	return { annotation, measurement, notify, root, notes }
}

/*
 * Like setup(), but getModelRoot() reads a variable the test can swap out — so a test can tell
 * whether a follow-up save converted its point through the model it started on (rootA) or
 * whatever model happens to be loaded when the follow-up actually runs (rootB).
 */
function setupSwappableRoot() {
	const annotation = fakeTool('a')
	const measurement = fakeTool('m')
	const notify = jest.fn()
	const state = { root: new THREE.Group() }
	state.root.position.set(10, 0, 0)
	const notes = useSharedNotes({ annotation, measurement, getModelRoot: () => state.root, notify })
	return { annotation, measurement, notify, notes, state }
}

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => jest.useRealTimers())

test('load draws shared notes in scene space and reports edit rights', async () => {
	const { annotation, measurement, notes } = setup()
	const api = fakeApi({
		list: jest.fn().mockResolvedValue({
			canEdit: false,
			notes: [
				{ id: 1, type: 'annotation', payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'Hole' }, author: { uid: 'bob', displayName: 'Bob' } },
				{ id: 2, type: 'measurement', payload: { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] }, author: null },
			],
			private: [],
		}),
	})

	await notes.load(api)

	expect(annotation.items[0].point.x).toBeCloseTo(11)
	expect(annotation.items[0].meta).toMatchObject({ noteId: 1, saveState: 'shared', author: { displayName: 'Bob' } })
	expect(measurement.items[0].point2.y).toBeCloseTo(1)
	expect(annotation.canAdd).toBe(false)
	expect(notes.canEdit.value).toBe(false)
	expect(notes.status.value).toBe('readonly')
})

test('private legacy notes are drawn but marked private', async () => {
	const { annotation, notes } = setup()
	await notes.load(fakeApi({
		list: jest.fn().mockResolvedValue({
			canEdit: false,
			notes: [],
			private: [{ id: 'private-0', type: 'annotation', payload: { space: 'scene', point: { x: 1, y: 2, z: 3 }, text: 'Mine' }, author: null }],
		}),
	}))

	expect(annotation.items[0].meta.saveState).toBe('private')
	expect(annotation.items[0].point.x).toBe(1)
})

test('scene-space shared notes are converted once when the user can edit', async () => {
	const { notes } = setup()
	const api = fakeApi({
		list: jest.fn().mockResolvedValue({
			canEdit: true,
			notes: [{ id: 5, type: 'annotation', payload: { space: 'scene', point: { x: 12, y: 0, z: 0 }, text: 'Old' }, author: null }],
			private: [],
		}),
	})

	await notes.load(api)
	await flushPromises()

	expect(api.update).toHaveBeenCalledTimes(1)
	expect(api.update).toHaveBeenCalledWith(5, { space: 'model', point: { x: 2, y: 0, z: 0 }, text: 'Old' })
})

/** Review focus: switching models clears the old notes locally, never on the server. */
test('load() clears previous notes silently', async () => {
	const { annotation, notes } = setup()
	const api = fakeApi()
	await notes.load(api)
	annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })
	await flushPromises()

	await notes.load(fakeApi())

	expect(annotation.items).toHaveLength(0)
	expect(api.remove).not.toHaveBeenCalled()
})

test('an added annotation is saved in model space and takes the server id', async () => {
	const { annotation, notes } = setup()
	const api = fakeApi()
	await notes.load(api)

	const item = annotation.userAdd({ point: new THREE.Vector3(11, 0, 0), text: 'Note' })
	expect(item.meta.saveState).toBe('saving')
	await flushPromises()

	expect(api.create).toHaveBeenCalledWith('annotation', { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'Note' })
	expect(item.meta).toMatchObject({ noteId: 100, saveState: 'saved', author: { displayName: 'Alice' } })
})

test('a failed save is marked failed, notifies, and retry saves it', async () => {
	const { measurement, notes, notify } = setup()
	const api = fakeApi({ create: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 7, author: null }) })
	await notes.load(api)

	const item = measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
	await flushPromises()

	expect(item.meta.saveState).toBe('failed')
	expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))

	await notes.retry('measurement', item)

	expect(api.create).toHaveBeenLastCalledWith('measurement', { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
	expect(item.meta).toMatchObject({ noteId: 7, saveState: 'saved' })
})

test('retry through a read-only view, as the panel holds, saves the note itself, once', async () => {
	const { measurement, notes } = setup()
	const api = fakeApi({ create: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 7, author: null }) })
	await notes.load(api)
	const item = measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
	await flushPromises()
	expect(item.meta.saveState).toBe('failed')

	await notes.retry('measurement', readonly(item))

	expect(item.meta).toMatchObject({ noteId: 7, saveState: 'saved' })
	// Saved now: another retry has nothing to create
	await notes.retry('measurement', readonly(item))
	expect(api.create).toHaveBeenCalledTimes(2)
	expect(api.update).not.toHaveBeenCalled()
})

test('discard through a read-only view removes the note', async () => {
	const { annotation, notes } = setup()
	const api = fakeApi({ create: jest.fn().mockRejectedValue(new Error('offline')) })
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })
	await flushPromises()

	notes.discard('annotation', readonly(item))

	expect(annotation.items).toHaveLength(0)
	expect(api.remove).not.toHaveBeenCalled()
})

test('discard removes a never-saved note locally only', async () => {
	const { annotation, notes } = setup()
	const api = fakeApi({ create: jest.fn().mockRejectedValue(new Error('offline')) })
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })
	await flushPromises()

	notes.discard('annotation', item)

	expect(annotation.items).toHaveLength(0)
	expect(api.remove).not.toHaveBeenCalled()
})

test('text edits are saved once, after typing stops', async () => {
	const { annotation, notes } = setup()
	const api = fakeApi()
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(10, 0, 0), text: 'A' })
	await flushPromises() // real timers: let the first save finish and hand back its id

	jest.useFakeTimers()
	annotation.userEditText(item, 'Ab')
	annotation.userEditText(item, 'Abc')
	jest.advanceTimersByTime(TEXT_SAVE_DEBOUNCE_MS - 1)
	expect(api.update).not.toHaveBeenCalled()
	jest.advanceTimersByTime(1)
	jest.useRealTimers()
	await flushPromises()

	expect(api.update).toHaveBeenCalledTimes(1)
	expect(api.update).toHaveBeenCalledWith(100, { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'Abc' }, expect.anything())
})

/** Review focus: typing before the first save answers must not lose the text. */
test('text typed during the first save is sent afterwards', async () => {
	let resolveCreate
	const api = fakeApi({ create: jest.fn(() => new Promise(r => { resolveCreate = r })) })
	const { annotation, notes } = setup()
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(10, 0, 0), text: 'A' })

	annotation.userEditText(item, 'Typed early')
	resolveCreate({ id: 55, author: null })
	await flushPromises()
	notes.leave()
	await flushPromises()

	expect(api.update).toHaveBeenCalledWith(55, expect.objectContaining({ text: 'Typed early' }), expect.anything())
})

/** Review focus: deleting mid-save must not leave an orphan on the server. */
test('delete during save removes the note once the server answers', async () => {
	let resolveCreate
	const api = fakeApi({ create: jest.fn(() => new Promise(r => { resolveCreate = r })) })
	const { annotation, notes } = setup()
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })

	annotation.userDelete(item)
	resolveCreate({ id: 77, author: null })
	await flushPromises()

	expect(api.remove).toHaveBeenCalledWith(77)
})

test('a saved note is deleted on the server', async () => {
	const { annotation, notes } = setup()
	const api = fakeApi()
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })
	await flushPromises()

	annotation.userDelete(item)
	await flushPromises()

	expect(api.remove).toHaveBeenCalledWith(100)
})

test('read-only: a new measurement stays local and nothing is sent', async () => {
	const { measurement, notes } = setup()
	const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: false, notes: [], private: [] }) })
	await notes.load(api)

	const item = measurement.userAdd({ point1: new THREE.Vector3(), point2: new THREE.Vector3(1, 0, 0) })
	await flushPromises()

	expect(item.meta.saveState).toBe('local')
	expect(api.create).not.toHaveBeenCalled()
})

test('a failed load reports an error and leaves the tools usable', async () => {
	const { notes } = setup()

	await notes.load(fakeApi({ list: jest.fn().mockRejectedValue(new Error('500')) }))

	expect(notes.status.value).toBe('error')
	expect(notes.canEdit.value).toBe(false)
})

test('a failed load notifies', async () => {
	const { notes, notify } = setup()

	await notes.load(fakeApi({ list: jest.fn().mockRejectedValue(new Error('500')) }))

	expect(notify).toHaveBeenCalledWith({
		type: 'error',
		title: 'Notes not loaded',
		message: 'Shared annotations and measurements could not be loaded.',
	})
})

test('retry on a note that is already saving does not send a second create', async () => {
	let resolveCreate
	const api = fakeApi({ create: jest.fn(() => new Promise(r => { resolveCreate = r })) })
	const { annotation, notes } = setup()
	await notes.load(api)
	const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })
	expect(item.meta.saveState).toBe('saving')

	await notes.retry('annotation', item)

	expect(api.create).toHaveBeenCalledTimes(1)
	resolveCreate({ id: 1, author: null })
	await flushPromises()
	expect(item.meta).toMatchObject({ noteId: 1, saveState: 'saved' })
})

/** Review focus: a create/update/delete that resolves after a model switch must stay on its own model. */
test('delete during save across a model switch removes the note from the model it was created on', async () => {
	let resolveCreate
	const apiA = fakeApi({ create: jest.fn(() => new Promise(r => { resolveCreate = r })) })
	const apiB = fakeApi()
	const { annotation, notes } = setup()
	await notes.load(apiA)
	const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'x' })

	annotation.userDelete(item)
	await notes.load(apiB)
	resolveCreate({ id: 77, author: null })
	await flushPromises()

	expect(apiA.remove).toHaveBeenCalledWith(77)
	expect(apiB.remove).not.toHaveBeenCalled()
})

/** Review focus: the follow-up save must convert through the note's own model, not the newly loaded one. */
test('text typed during the first save across a model switch is sent to the model it was created on', async () => {
	let resolveCreate
	const apiA = fakeApi({ create: jest.fn(() => new Promise(r => { resolveCreate = r })) })
	const apiB = fakeApi()
	const { annotation, notes, state } = setupSwappableRoot()
	await notes.load(apiA)
	const item = annotation.userAdd({ point: new THREE.Vector3(10, 0, 0), text: 'A' })

	annotation.userEditText(item, 'Typed early')
	const rootB = new THREE.Group()
	rootB.position.set(100, 0, 0)
	state.root = rootB
	await notes.load(apiB)
	resolveCreate({ id: 55, author: null })
	await flushPromises()
	notes.leave()
	await flushPromises()

	expect(apiA.update).toHaveBeenCalledWith(55, { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'Typed early' }, expect.anything())
	expect(apiB.update).not.toHaveBeenCalled()
})

test('a pending debounced edit at switch time is sent to the model it was typed on, not the new one', async () => {
	const apiA = fakeApi()
	const apiB = fakeApi()
	const { annotation, notes } = setup()
	await notes.load(apiA)
	const item = annotation.userAdd({ point: new THREE.Vector3(10, 0, 0), text: 'A' })
	await flushPromises()

	annotation.userEditText(item, 'Ab')
	await notes.load(apiB)
	await flushPromises()

	expect(apiA.update).toHaveBeenCalledWith(100, { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'Ab' }, expect.anything())
	expect(apiB.update).not.toHaveBeenCalled()
})

/** Review focus: getModelRoot() has already moved on to rootB by the time this follow-up runs. */
test('a text edit saved after a model switch converts through the model the note was created on, not the newly loaded one', async () => {
	const apiA = fakeApi()
	const apiB = fakeApi()
	const { annotation, notes, state } = setupSwappableRoot()
	await notes.load(apiA)
	const item = annotation.userAdd({ point: new THREE.Vector3(11, 0, 0), text: 'A' })
	await flushPromises() // let the create finish, note takes its server id

	annotation.userEditText(item, 'Ab')
	const rootB = new THREE.Group()
	rootB.position.set(100, 0, 0)
	state.root = rootB
	await notes.load(apiB)
	await flushPromises()

	expect(apiA.update).toHaveBeenCalledWith(100, { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'Ab' }, expect.anything())
	expect(apiB.update).not.toHaveBeenCalled()
})

test('a stale list() resolving after a newer load() draws nothing and leaves canEdit/status on the new model', async () => {
	let resolveListA
	const apiA = fakeApi({ list: jest.fn(() => new Promise(r => { resolveListA = r })) })
	const apiB = fakeApi({
		list: jest.fn().mockResolvedValue({
			canEdit: false,
			notes: [{ id: 9, type: 'annotation', payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'B note' }, author: null }],
			private: [],
		}),
	})
	const { annotation, notes } = setup()

	const loadA = notes.load(apiA)
	await notes.load(apiB)

	resolveListA({
		canEdit: true,
		notes: [{ id: 1, type: 'annotation', payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'A note' }, author: null }],
		private: [],
	})
	await loadA
	await flushPromises()

	expect(annotation.items).toHaveLength(1)
	expect(annotation.items[0].meta.noteId).toBe(9)
	expect(notes.canEdit.value).toBe(false)
	expect(notes.status.value).toBe('readonly')
})

/*
 * A diameter is a type of its own as well, three points of its circle: a viewer from before
 * diameters skips it.
 */
describe('diameters', () => {
	const points = [{ x: 5, y: 0, z: 0 }, { x: -5, y: 0, z: 0 }, { x: 0, y: 5, z: 0 }]

	test('is saved as a diameter note, in model space', async () => {
		const { measurement, notes } = setup()
		const api = fakeApi()
		await notes.load(api)
		const item = measurement.userAdd({
			type: 'diameter',
			point1: new THREE.Vector3(15, 0, 0),
			point2: new THREE.Vector3(5, 0, 0),
			point3: new THREE.Vector3(10, 5, 0),
		})
		await flushPromises()
		expect(api.create).toHaveBeenCalledWith('diameter', { space: 'model', points })
		expect(item.meta.saveState).toBe('saved')
	})

	test('stored, it is drawn back in scene space, with its author', async () => {
		const { measurement, notes } = setup()
		const api = fakeApi({
			list: jest.fn().mockResolvedValue({
				canEdit: false,
				notes: [{ id: 9, type: 'diameter', payload: { space: 'model', points }, author: { uid: 'bob', displayName: 'Bob' } }],
				private: [],
			}),
		})
		await notes.load(api)
		expect(measurement.items).toHaveLength(1)
		const [diameter] = measurement.items
		expect(diameter.type).toBe('diameter')
		expect(diameter.point1.x).toBeCloseTo(15)
		expect(diameter.point2.x).toBeCloseTo(5)
		expect(diameter.point3.y).toBeCloseTo(5)
		expect(diameter.meta).toMatchObject({ noteId: 9, saveState: 'shared' })
	})
})

/*
 * An angle is stored as a note type of its own, point / corner / point, so a viewer that
 * predates angles skips it instead of drawing its first two points as a distance.
 */
describe('angles', () => {
	test('an angle is saved as an angle note, in model space, corner in the middle', async () => {
		const { measurement, notes } = setup()
		const api = fakeApi()
		await notes.load(api)

		const item = measurement.userAdd({
			type: 'angle',
			point1: new THREE.Vector3(11, 0, 0),
			vertex: new THREE.Vector3(10, 0, 0),
			point2: new THREE.Vector3(10, 1, 0),
		})
		await flushPromises()

		expect(api.create).toHaveBeenCalledWith('angle', {
			space: 'model',
			points: [{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }],
		})
		expect(item.meta.noteId).toBe(100)
		expect(item.meta.saveState).toBe('saved')
	})

	test('a distance is still saved as a measurement note', async () => {
		const { measurement, notes } = setup()
		const api = fakeApi()
		await notes.load(api)
		measurement.userAdd({ type: 'distance', point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
		await flushPromises()
		expect(api.create).toHaveBeenCalledWith('measurement', expect.objectContaining({ points: expect.any(Array) }))
		expect(api.create.mock.calls[0][1].points).toHaveLength(2)
	})

	test('a stored angle is drawn back in scene space, with its author', async () => {
		const { measurement, notes } = setup()
		const api = fakeApi({
			list: jest.fn().mockResolvedValue({
				canEdit: false,
				notes: [{
					id: 7,
					type: 'angle',
					payload: { space: 'model', points: [{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] },
					author: { uid: 'bob', displayName: 'Bob' },
				}],
				private: [],
			}),
		})
		await notes.load(api)

		expect(measurement.items).toHaveLength(1)
		const [angle] = measurement.items
		expect(angle.type).toBe('angle')
		expect(angle.vertex.x).toBeCloseTo(10)
		expect(angle.point1.x).toBeCloseTo(11)
		expect(angle.point2.y).toBeCloseTo(1)
		expect(angle.meta).toMatchObject({ noteId: 7, author: { uid: 'bob', displayName: 'Bob' }, saveState: 'shared', state: 'open', replies: [] })
	})

	test('a failed angle save retries as an angle', async () => {
		const { measurement, notes } = setup()
		const api = fakeApi({ create: jest.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ id: 5, author: null }) })
		await notes.load(api)
		const item = measurement.userAdd({
			type: 'angle',
			point1: new THREE.Vector3(11, 0, 0),
			vertex: new THREE.Vector3(10, 0, 0),
			point2: new THREE.Vector3(10, 1, 0),
		})
		await flushPromises()
		expect(item.meta.saveState).toBe('failed')

		await notes.retry('measurement', item)
		expect(api.create).toHaveBeenLastCalledWith('angle', expect.objectContaining({ space: 'model' }))
		expect(item.meta.saveState).toBe('saved')
	})
})

describe('note review', () => {
	const annotationNote = (id, extra = {}) => ({
		id, type: 'annotation', payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: `Note ${id}` }, author: { uid: 'bob', displayName: 'Bob' }, ...extra,
	})
	const measurementNote = (id, extra = {}) => ({
		id, type: 'measurement', payload: { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }] }, author: null, ...extra,
	})
	const resolvedNote = { state: 'resolved', resolvedBy: { uid: 'omar', displayName: 'Omar' }, resolvedAt: 1_800_000_000 }

	// The review calls live on the api's lazily loaded review client
	const REVIEW = ['setState', 'addReply', 'updateReply', 'removeReply', 'people']

	async function loaded(notesList, apiOverrides = {}) {
		const ctx = setup()
		const review = Object.fromEntries(REVIEW.filter((name) => name in apiOverrides).map((name) => [name, apiOverrides[name]]))
		const rest = Object.fromEntries(Object.entries(apiOverrides).filter(([name]) => !REVIEW.includes(name)))
		const api = fakeApi({
			list: jest.fn().mockResolvedValue({ canEdit: true, notes: notesList, private: [] }),
			review: jest.fn().mockResolvedValue(review),
			...rest,
		})
		await ctx.notes.load(api)
		return { ...ctx, api }
	}

	test('notes that came without a state are open, with no thread', async () => {
		const { annotation } = await loaded([annotationNote(1)])

		expect(annotation.items[0].meta).toMatchObject({ state: 'open', resolvedBy: null, resolvedAt: null, replies: [], mentions: {} })
	})

	test('a resolved note comes with who resolved it and when, and its thread', async () => {
		const reply = { id: 5, text: 'Done', author: { uid: 'omar', displayName: 'Omar' }, createdAt: 2, updatedAt: 2, mentions: [] }
		const { annotation } = await loaded([annotationNote(1, { ...resolvedNote, replies: [reply], mentions: { sara: 'Sara' } })])

		expect(annotation.items[0].meta).toMatchObject({ state: 'resolved', resolvedBy: { uid: 'omar' }, resolvedAt: 1_800_000_000, replies: [reply], mentions: { sara: 'Sara' } })
	})

	test('an empty mentions list from the server is no names', async () => {
		const { annotation } = await loaded([annotationNote(1, { mentions: [] })])

		expect(annotation.items[0].meta.mentions).toEqual({})
	})

	test('markers of resolved notes are hidden, and shown dimmed on request', async () => {
		const { annotation, measurement, notes } = await loaded([
			annotationNote(1, resolvedNote),
			annotationNote(2),
			measurementNote(3, resolvedNote),
		])
		const [resolvedAnnotation, openAnnotation] = annotation.items
		const [resolvedMeasurement] = measurement.items

		expect(annotation.looks.get(resolvedAnnotation.id)).toBe('hidden')
		expect(annotation.looks.get(openAnnotation.id)).toBe('normal')
		expect(measurement.looks.get(resolvedMeasurement.id)).toBe('hidden')

		notes.setShowResolved(true)

		expect(notes.showResolved.value).toBe(true)
		expect(annotation.looks.get(resolvedAnnotation.id)).toBe('dim')
		expect(annotation.looks.get(openAnnotation.id)).toBe('normal')

		notes.setShowResolved(false)
		expect(measurement.looks.get(resolvedMeasurement.id)).toBe('hidden')
	})

	test('a resolved note that is pointed at shows its marker, dimmed, until another is', async () => {
		const { annotation, measurement, notes } = await loaded([annotationNote(1, resolvedNote), measurementNote(2, resolvedNote)])
		const [note] = annotation.items
		const [distance] = measurement.items

		notes.pointAt(note.id)
		expect(annotation.looks.get(note.id)).toBe('dim')
		expect(measurement.looks.get(distance.id)).toBe('hidden')

		notes.pointAt(distance.id)
		expect(annotation.looks.get(note.id)).toBe('hidden')
		expect(measurement.looks.get(distance.id)).toBe('dim')

		// The switch for all of them neither hides it nor is changed by it
		notes.setShowResolved(false)
		expect(measurement.looks.get(distance.id)).toBe('dim')
		notes.pointAt(null)
		expect(measurement.looks.get(distance.id)).toBe('hidden')
	})

	test('the label in the scene shows a mentioned person by name', async () => {
		const { annotation } = await loaded([annotationNote(1, { payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'Ask @sara' }, mentions: { sara: 'Sara Ahmed' } })])

		expect(annotation.labelFormatter(annotation.items[0])).toBe('Ask @Sara Ahmed')
	})

	test('resolving goes to the server and is drawn from its answer', async () => {
		const setState = jest.fn().mockResolvedValue({ ...annotationNote(1, resolvedNote), replies: [] })
		const { annotation, notes } = await loaded([annotationNote(1)], { setState })
		const item = annotation.items[0]

		const done = await notes.setState('annotation', item, 'resolved')

		expect(done).toBe(true)
		expect(setState).toHaveBeenCalledWith(1, 'resolved')
		expect(item.meta).toMatchObject({ state: 'resolved', resolvedBy: { uid: 'omar' } })
		expect(annotation.looks.get(item.id)).toBe('hidden')
	})

	test('reopening brings the marker back', async () => {
		const setState = jest.fn().mockResolvedValue({ ...annotationNote(1), state: 'open', resolvedBy: null, resolvedAt: null })
		const { annotation, notes } = await loaded([annotationNote(1, resolvedNote)], { setState })
		const item = annotation.items[0]

		await notes.setState('annotation', item, 'open')

		expect(item.meta).toMatchObject({ state: 'open', resolvedBy: null, resolvedAt: null })
		expect(annotation.looks.get(item.id)).toBe('normal')
	})

	test('a refused state change leaves the note as it was and says so', async () => {
		const setState = jest.fn().mockRejectedValue(new Error('403'))
		const { annotation, notes, notify } = await loaded([annotationNote(1)], { setState })
		const item = annotation.items[0]

		const done = await notes.setState('annotation', item, 'resolved')

		expect(done).toBe(false)
		expect(item.meta.state).toBe('open')
		expect(notify).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', title: 'The note was not changed' }))
	})

	test('a note not yet saved has nothing to resolve', async () => {
		const setState = jest.fn()
		// The server has not answered the create yet, so the note has no id
		const { annotation, notes } = await loaded([], { setState, create: jest.fn(() => new Promise(() => {})) })
		const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'New' })

		expect(await notes.setState('annotation', item, 'resolved')).toBe(false)
		expect(setState).not.toHaveBeenCalled()
	})

	test('a reply is added to the thread from the server\'s answer, and a resolved note stays resolved', async () => {
		const reply = { id: 8, text: 'Thanks', author: { uid: 'alice', displayName: 'Alice' }, createdAt: 3, updatedAt: 3, mentions: {} }
		const addReply = jest.fn().mockResolvedValue(reply)
		const { annotation, notes } = await loaded([annotationNote(1, resolvedNote)], { addReply })
		const item = annotation.items[0]

		expect(await notes.addReply(item, 'Thanks')).toBe(true)

		expect(addReply).toHaveBeenCalledWith(1, 'Thanks')
		expect(item.meta.replies).toEqual([reply])
		expect(item.meta.state).toBe('resolved')
		expect(annotation.looks.get(item.id)).toBe('hidden')
	})

	test('a failed reply is not added', async () => {
		const addReply = jest.fn().mockRejectedValue(new Error('down'))
		const { annotation, notes, notify } = await loaded([annotationNote(1)], { addReply })

		expect(await notes.addReply(annotation.items[0], 'Hi')).toBe(false)

		expect(annotation.items[0].meta.replies).toEqual([])
		expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Reply not saved' }))
	})

	test('a reply is replaced on edit and dropped on delete', async () => {
		const one = { id: 1, text: 'One', mentions: {} }
		const two = { id: 2, text: 'Two', mentions: {} }
		const updateReply = jest.fn().mockResolvedValue({ id: 2, text: 'Two, edited', mentions: {} })
		const removeReply = jest.fn().mockResolvedValue(undefined)
		const { annotation, notes } = await loaded([annotationNote(1, { replies: [one, two] })], { updateReply, removeReply })
		const item = annotation.items[0]

		await notes.updateReply(item, 2, 'Two, edited')
		expect(item.meta.replies.map((r) => r.text)).toEqual(['One', 'Two, edited'])
		expect(updateReply).toHaveBeenCalledWith(1, 2, 'Two, edited')

		await notes.removeReply(item, 1)
		expect(item.meta.replies.map((r) => r.id)).toEqual([2])
		expect(removeReply).toHaveBeenCalledWith(1, 1)
	})

	test('people to mention are asked of the model the note belongs to, and a failure is no people', async () => {
		const people = jest.fn().mockResolvedValueOnce([{ id: 'sara', label: 'Sara' }]).mockRejectedValueOnce(new Error('down'))
		const { annotation, notes } = await loaded([annotationNote(1)], { people })

		expect(await notes.findPeople(annotation.items[0], 'sa')).toEqual([{ id: 'sara', label: 'Sara' }])
		expect(await notes.findPeople(annotation.items[0], 'sa')).toEqual([])
	})

	test('a mention chosen in the editor is remembered, and the label redrawn', async () => {
		const { annotation, notes } = await loaded([annotationNote(1)])
		const item = annotation.items[0]

		notes.learnMentions(item, { sara: 'Sara Ahmed' })

		expect(item.meta.mentions).toEqual({ sara: 'Sara Ahmed' })
		expect(annotation.refreshAnnotationLabel).toHaveBeenCalledWith(item.id)
	})

	test('saving the text brings back the names of whoever it mentions', async () => {
		jest.useFakeTimers()
		const update = jest.fn().mockResolvedValue({ mentions: { sara: 'Sara Ahmed' } })
		const { annotation, notes } = await loaded([annotationNote(1)], { update })
		const item = annotation.items[0]

		annotation.userEditText(item, 'Ask @sara ')
		jest.advanceTimersByTime(TEXT_SAVE_DEBOUNCE_MS + 1)
		jest.useRealTimers()
		await flushPromises()

		expect(item.meta.mentions).toEqual({ sara: 'Sara Ahmed' })
		expect(annotation.refreshAnnotationLabel).toHaveBeenCalledWith(item.id)
		expect(notes.status.value).toBe('saved')
	})

	test('a note made here is open once the server has it', async () => {
		const { annotation } = await loaded([], { create: jest.fn().mockResolvedValue({ id: 31, author: null, state: 'open', replies: [], mentions: [] }) })
		const item = annotation.userAdd({ point: new THREE.Vector3(), text: 'New' })
		await flushPromises()

		expect(item.meta).toMatchObject({ noteId: 31, state: 'open', replies: [] })
	})

	test('a read-only view of a note, as the panel holds, changes the note itself', async () => {
		const setState = jest.fn().mockResolvedValue({ ...annotationNote(1, resolvedNote), replies: [] })
		const addReply = jest.fn().mockResolvedValue({ id: 8, text: 'Thanks', mentions: {} })
		const { annotation, notes } = await loaded([annotationNote(1)], { setState, addReply })
		const entry = annotation.items[0]
		const view = readonly(entry)

		await notes.setState('annotation', view, 'resolved')
		await notes.addReply(view, 'Thanks')
		notes.learnMentions(view, { sara: 'Sara Ahmed' })

		expect(entry.meta.state).toBe('resolved')
		expect(entry.meta.replies).toHaveLength(1)
		expect(entry.meta.mentions).toEqual({ sara: 'Sara Ahmed' })
	})
})

/*
 * The transform gizmo, Reset, Print check's "Lay on a face" and a scan's "Which way is up"
 * move the model root. A note is where it is on the model: saving its text, or retrying its
 * first save, after such a move must not move it.
 */
describe('a note after the model is moved', () => {
	test('a text edit keeps the place the note was created at', async () => {
		const { annotation, notes, root } = setup()
		const api = fakeApi()
		await notes.load(api)
		const item = annotation.userAdd({ point: new THREE.Vector3(11, 0, 0), text: 'A' })
		await flushPromises()
		expect(api.create).toHaveBeenCalledWith('annotation', { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'A' })

		root.position.set(50, 0, 0)
		root.updateMatrixWorld(true)
		annotation.userEditText(item, 'Ab')
		await new Promise(resolve => setTimeout(resolve, TEXT_SAVE_DEBOUNCE_MS + 20))
		await flushPromises()

		expect(api.update).toHaveBeenCalledWith(100, { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'Ab' }, expect.anything())
	})

	test('a text edit of a loaded note keeps the place it was stored at', async () => {
		const { annotation, notes, root } = setup()
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 5, type: 'annotation', author: null, payload: { space: 'model', point: { x: 2, y: 3, z: 4 }, text: 'A' } }] }) })
		await notes.load(api)
		const item = annotation.items[0]

		root.rotation.set(0, Math.PI / 2, 0)
		root.updateMatrixWorld(true)
		annotation.userEditText(item, 'Ab')
		await new Promise(resolve => setTimeout(resolve, TEXT_SAVE_DEBOUNCE_MS + 20))
		await flushPromises()

		expect(api.update).toHaveBeenCalledWith(5, { space: 'model', point: { x: 2, y: 3, z: 4 }, text: 'Ab' }, expect.anything())
	})

	test('a retried angle keeps its three points, corner in the middle', async () => {
		const { measurement, notes, root } = setup()
		const api = fakeApi({ create: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 8, author: null }) })
		await notes.load(api)
		const item = measurement.userAdd({ type: 'angle', point1: new THREE.Vector3(11, 0, 0), vertex: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
		await flushPromises()

		root.position.set(0, 0, 25)
		root.updateMatrixWorld(true)
		await notes.retry('measurement', item)

		expect(api.create).toHaveBeenLastCalledWith('angle', { space: 'model', points: [{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
	})

	test('a legacy note in scene space, edited after a move, keeps the place it was converted to', async () => {
		const { annotation, notes, root } = setup()
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 6, type: 'annotation', author: null, payload: { space: 'scene', point: { x: 12, y: 0, z: 0 }, text: 'A' } }] }) })
		await notes.load(api)
		await flushPromises()
		// Converted once, on load, through the model as it was
		expect(api.update).toHaveBeenCalledWith(6, { space: 'model', point: { x: 2, y: 0, z: 0 }, text: 'A' })

		root.position.set(-5, 0, 0)
		root.updateMatrixWorld(true)
		annotation.userEditText(annotation.items[0], 'Ab')
		await new Promise(resolve => setTimeout(resolve, TEXT_SAVE_DEBOUNCE_MS + 20))
		await flushPromises()

		expect(api.update).toHaveBeenLastCalledWith(6, { space: 'model', point: { x: 2, y: 0, z: 0 }, text: 'Ab' }, expect.anything())
	})

	test('a retried save keeps the place the measurement was taken at', async () => {
		const { measurement, notes, root } = setup()
		const api = fakeApi({ create: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ id: 7, author: null }) })
		await notes.load(api)
		const item = measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
		await flushPromises()
		expect(item.meta.saveState).toBe('failed')

		root.position.set(-30, 0, 0)
		root.updateMatrixWorld(true)
		await notes.retry('measurement', item)

		expect(api.create).toHaveBeenLastCalledWith('measurement', { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
	})
})

test('a pre-3.6 note in scene space, edited with no model to convert through, stays in scene space', async () => {
	const annotation = fakeTool('a')
	const measurement = fakeTool('m')
	const notes = useSharedNotes({ annotation, measurement, getModelRoot: () => null, notify: jest.fn() })
	const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 6, type: 'annotation', author: null, payload: { space: 'scene', point: { x: 5, y: 6, z: 7 }, text: 'A' } }] }) })
	await notes.load(api)

	annotation.userEditText(annotation.items[0], 'Ab')
	await new Promise(resolve => setTimeout(resolve, TEXT_SAVE_DEBOUNCE_MS + 20))
	await flushPromises()

	expect(api.update).toHaveBeenCalledWith(6, { space: 'scene', point: { x: 5, y: 6, z: 7 }, text: 'Ab' }, expect.anything())
})

/*
 * Opening a file clears the notes and asks for its list. Measure can stay on across the
 * switch, so a distance can be taken before the list arrives, while it is not yet known
 * whether the person may edit: it waits, and is saved once the list says they may.
 */
describe('a note taken while the notes are loading', () => {
	test('is saved once the list says the person may edit', async () => {
		const { measurement, notes } = setup()
		let answer
		const api = fakeApi({ list: jest.fn().mockImplementation(() => new Promise((resolve) => { answer = resolve })) })
		const loading = notes.load(api)
		const item = measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
		expect(item.meta.saveState).toBe('local')
		expect(api.create).not.toHaveBeenCalled()

		answer({ canEdit: true, notes: [], private: [] })
		await loading
		await flushPromises()

		expect(api.create).toHaveBeenCalledWith('measurement', { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
		expect(item.meta).toMatchObject({ noteId: 100, saveState: 'saved' })
	})

	test('stays the person\'s own when the list says they may not edit', async () => {
		const { measurement, notes } = setup()
		let answer
		const api = fakeApi({ list: jest.fn().mockImplementation(() => new Promise((resolve) => { answer = resolve })) })
		const loading = notes.load(api)
		const item = measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })

		answer({ canEdit: false, notes: [], private: [] })
		await loading
		await flushPromises()

		expect(api.create).not.toHaveBeenCalled()
		expect(item.meta.saveState).toBe('local')
	})

	test('is not saved if it was deleted before the list arrived', async () => {
		const { measurement, notes } = setup()
		let answer
		const api = fakeApi({ list: jest.fn().mockImplementation(() => new Promise((resolve) => { answer = resolve })) })
		const loading = notes.load(api)
		const item = measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
		measurement.userDelete(item)

		answer({ canEdit: true, notes: [], private: [] })
		await loading
		await flushPromises()

		expect(api.create).not.toHaveBeenCalled()
	})
})

describe('a note taken while the notes are loading, saved once they have', () => {
	const deferredList = () => {
		let answer
		const list = jest.fn().mockImplementation(() => new Promise((resolve) => { answer = resolve }))
		return { list, answer: (data) => answer(data) }
	}

	test('is saved where it was taken, though another file was opened meanwhile', async () => {
		const { measurement, notes, state } = setupSwappableRoot()
		const { list, answer } = deferredList()
		const api = fakeApi({ list })
		const loading = notes.load(api)
		measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })

		// Another file is opening: no model for now
		state.root = null
		answer({ canEdit: true, notes: [], private: [] })
		await loading
		await flushPromises()

		expect(api.create).toHaveBeenCalledWith('measurement', { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
	})

	test('is saved where it was taken, though the model turned meanwhile', async () => {
		const { measurement, notes, root } = setup()
		const { list, answer } = deferredList()
		const api = fakeApi({ list })
		const loading = notes.load(api)
		measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })

		// A scan's saved "up" turns it
		root.rotation.set(Math.PI / 2, 0, 0)
		root.updateMatrixWorld(true)
		answer({ canEdit: true, notes: [], private: [] })
		await loading
		await flushPromises()

		expect(api.create).toHaveBeenCalledWith('measurement', { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
	})
})

test('an annotation imported while the notes load is saved once the list says the person may edit', async () => {
	const { annotation, notes } = setup()
	let answer
	const api = fakeApi({ list: jest.fn().mockImplementation(() => new Promise((resolve) => { answer = resolve })) })
	const loading = notes.load(api)
	// An import adds through the same hook, whatever canAdd says
	const item = annotation.userAdd({ point: new THREE.Vector3(11, 0, 0), text: 'Imported' })
	expect(item.meta.saveState).toBe('local')

	answer({ canEdit: true, notes: [], private: [] })
	await loading
	await flushPromises()

	expect(api.create).toHaveBeenCalledWith('annotation', { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'Imported' })
	expect(item.meta.saveState).toBe('saved')
})

describe('placeOnModel', () => {
	test('is where a note was taken on the model, after the model moved', async () => {
		const { annotation, notes, root } = setup()
		await notes.load(fakeApi())
		const item = annotation.userAdd({ point: new THREE.Vector3(11, 0, 0), text: 'A' })
		await flushPromises()

		root.position.set(50, 0, 0)
		root.updateMatrixWorld(true)

		expect(notes.placeOnModel(item)).toEqual({ space: 'model', point: { x: 1, y: 0, z: 0 } })
	})

	test('is nothing for an entry shared notes do not know', () => {
		const { notes } = setup()
		expect(notes.placeOnModel({ id: 'x', point: new THREE.Vector3() })).toBeNull()
	})
})

/*
 * leave(): another file is being opened. The notes go at once, and nothing that answers
 * for the file being left afterwards draws, counts or speaks for the next one.
 */
describe('leave', () => {
	test('clears the notes silently, and a list still on its way draws nothing', async () => {
		const { annotation, notes } = setup()
		let answer
		const api = fakeApi({ list: jest.fn().mockImplementation(() => new Promise((resolve) => { answer = resolve })) })
		const loading = notes.load(api)

		notes.leave()
		answer({ canEdit: true, private: [], notes: [{ id: 5, type: 'annotation', author: null, payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'Late' } }] })
		await loading

		expect(annotation.items).toHaveLength(0)
		expect(notes.canEdit.value).toBe(false)
		expect(api.remove).not.toHaveBeenCalled()
	})

	test('sends a text edit still waiting to the file it was typed on, and says nothing if it fails', async () => {
		const { annotation, notes, notify } = setup()
		const api = fakeApi({ update: jest.fn().mockRejectedValue(new Error('offline')) })
		await notes.load(api)
		const item = annotation.userAdd({ point: new THREE.Vector3(11, 0, 0), text: 'A' })
		await flushPromises()
		annotation.userEditText(item, 'Ab')

		notes.leave()
		await flushPromises()

		expect(api.update).toHaveBeenCalledWith(100, { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'Ab' }, expect.anything())
		expect(annotation.items).toHaveLength(0)
		expect(notify).not.toHaveBeenCalled()
	})

	test('stops adding notes until the next file\'s list says who may', async () => {
		const { annotation, notes } = setup()
		await notes.load(fakeApi())
		expect(annotation.canAdd).toBe(true)

		notes.leave()

		expect(annotation.canAdd).toBe(false)
		// The next file may not open: nothing to say until its notes are asked for
		expect(notes.status.value).toBe('idle')
	})
})

/*
 * A scan's saved "up" turns it after it opens. Its notes are placed through the model as it
 * is when they are drawn, so they wait for the turn; the previous model's notes and edit
 * rights are gone at once, so nothing made meanwhile goes to the previous model.
 */
describe('notes that wait for the model to be ready', () => {
	test('are drawn through the model as it is once ready, with the list asked for at once', async () => {
		const { annotation, notes, root } = setup()
		let ready
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 3, type: 'annotation', author: null, payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'A' } }] }) })
		const loading = notes.load(api, { ready: new Promise((resolve) => { ready = resolve }) })
		expect(api.list).toHaveBeenCalled()
		await flushPromises()
		expect(annotation.items).toHaveLength(0)

		root.position.set(0, 20, 0)
		root.updateMatrixWorld(true)
		ready()
		await loading

		expect(annotation.items[0].point).toMatchObject({ x: 1, y: 20, z: 0 })
	})

	test('leave no timer behind once the model is ready in time', async () => {
		jest.useFakeTimers()
		const { annotation, notes } = setup()
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 3, type: 'annotation', author: null, payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'A' } }] }) })

		await notes.load(api, { ready: Promise.resolve() })

		expect(annotation.items).toHaveLength(1)
		expect(jest.getTimerCount()).toBe(0)
	})

	test('are drawn when the model could not be readied, as it is then', async () => {
		const { annotation, notes } = setup()
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 3, type: 'annotation', author: null, payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'A' } }] }) })

		await notes.load(api, { ready: Promise.reject(new Error('turn failed')) })

		expect(annotation.items).toHaveLength(1)
		expect(notes.status.value).toBe('saved')
	})

	test('are drawn after a few seconds through the model as it is, when it is never readied', async () => {
		jest.useFakeTimers()
		const { annotation, notes, root } = setup()
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, private: [], notes: [{ id: 3, type: 'annotation', author: null, payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text: 'A' } }] }) })

		const loading = notes.load(api, { ready: new Promise(() => {}) })
		await jest.advanceTimersByTimeAsync(READY_WAIT_MS - 1)
		expect(annotation.items).toHaveLength(0)
		await jest.advanceTimersByTimeAsync(1)
		await loading

		expect(annotation.items).toHaveLength(1)
		expect(annotation.items[0].point).toMatchObject({ x: 11, y: 0, z: 0 })
		expect(notes.status.value).toBe('saved')
	})

	test('of a file left while they waited are not drawn on the next one', async () => {
		const { annotation, notes } = setup()
		const note = (id, text) => ({ canEdit: true, private: [], notes: [{ id, type: 'annotation', author: null, payload: { space: 'model', point: { x: 1, y: 0, z: 0 }, text } }] })
		const apiA = fakeApi({ list: jest.fn().mockResolvedValue(note(3, 'Scan')) })
		let ready
		const first = notes.load(apiA, { ready: new Promise((resolve) => { ready = resolve }) })

		await notes.load(fakeApi({ list: jest.fn().mockResolvedValue(note(4, 'Next')) }))
		ready()
		await first

		expect(annotation.items.map(item => item.text)).toEqual(['Next'])
	})

	test('save a measurement taken meanwhile to the file just opened, where it was taken on it', async () => {
		const { measurement, notes, root } = setup()
		const apiA = fakeApi()
		await notes.load(apiA)
		const apiB = fakeApi()
		let ready
		const loading = notes.load(apiB, { ready: new Promise((resolve) => { ready = resolve }) })

		expect(notes.canEdit.value).toBe(false)
		measurement.userAdd({ point1: new THREE.Vector3(10, 0, 0), point2: new THREE.Vector3(10, 1, 0) })
		// The scan's saved up turns it before its notes are drawn
		root.rotation.set(Math.PI / 2, 0, 0)
		root.updateMatrixWorld(true)
		ready()
		await loading
		await flushPromises()

		expect(apiA.create).not.toHaveBeenCalled()
		expect(apiB.create).toHaveBeenCalledWith('measurement', { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }] })
	})
})

/*
 * An old note's place on the model comes from what was stored, not from where the tool drew
 * it: in Exploded view the tool draws it on its part where the part now is.
 */
test('a pre-3.6 note is converted from its stored point, though it was drawn elsewhere', async () => {
	const { annotation, notes } = setup()
	// What a tool does with a note on a part that has moved
	const draw = annotation.addAnnotationFromNote
	annotation.addAnnotationFromNote = (point, text, meta) => draw(point.clone().add(new THREE.Vector3(0, 7, 0)), text, meta)
	const api = fakeApi({
		list: jest.fn().mockResolvedValue({
			canEdit: true,
			notes: [{ id: 5, type: 'annotation', payload: { space: 'scene', point: { x: 12, y: 0, z: 0 }, text: 'Old' }, author: null }],
			private: [],
		}),
	})

	await notes.load(api)
	await flushPromises()

	expect(api.update).toHaveBeenCalledWith(5, { space: 'model', point: { x: 2, y: 0, z: 0 }, text: 'Old' })
})

describe('text that could not be saved', () => {
	const stored = (id, text) => ({ id, type: 'annotation', payload: { space: 'model', point: { x: 0, y: 0, z: id }, text }, author: { uid: 'bob', displayName: 'Bob' } })
	const gone = () => Object.assign(new Error('Request failed with status code 404'), { response: { status: 404, data: { error: 'Not found' } } })
	const typed = async (annotation, item, text) => {
		annotation.userEditText(item, text)
		await jest.advanceTimersByTimeAsync(TEXT_SAVE_DEBOUNCE_MS)
	}
	const opened = async (overrides) => {
		const parts = setup()
		const api = fakeApi({ list: jest.fn().mockResolvedValue({ canEdit: true, notes: [stored(1, 'One'), stored(2, 'Two')], private: [] }), ...overrides })
		await parts.notes.load(api)
		return { ...parts, api }
	}

	beforeEach(() => jest.useFakeTimers())
	afterEach(() => jest.useRealTimers())

	test('is still reported after another note was saved, until it is saved too', async () => {
		const update = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({})
		const { annotation, notes } = await opened({ update })
		const [one, two] = annotation.items

		await typed(annotation, one, 'One!')
		expect(notes.status.value).toBe('error')
		await typed(annotation, two, 'Two!')
		expect(two.meta.saveState).toBe('saved')
		expect(notes.status.value).toBe('error')
		expect(notes.hasUnsaved.value).toBe(true)

		await notes.retry('annotation', one)
		expect(notes.status.value).toBe('saved')
		expect(notes.hasUnsaved.value).toBe(false)
	})

	test('is no longer reported once its note is discarded or deleted', async () => {
		const { annotation, notes } = await opened({ create: jest.fn().mockRejectedValue(new Error('offline')) })
		const added = annotation.userAdd({ point: new THREE.Vector3(), text: 'New' })
		await jest.advanceTimersByTimeAsync(0)
		expect(notes.status.value).toBe('error')
		notes.discard('annotation', added)
		expect(notes.status.value).toBe('saved')

		const other = annotation.userAdd({ point: new THREE.Vector3(), text: 'New' })
		await jest.advanceTimersByTimeAsync(0)
		expect(notes.status.value).toBe('error')
		annotation.userDelete(other)
		expect(notes.status.value).toBe('saved')
	})

	test('of a note deleted meanwhile says so, and can be saved as a new note where it was', async () => {
		const { annotation, notes, api, notify } = await opened({ update: jest.fn().mockRejectedValue(gone()) })
		const [one] = annotation.items
		one.meta.replies = [{ id: 5 }]

		await typed(annotation, one, 'One!')
		expect(one.meta.saveState).toBe('gone')
		expect(one.text).toBe('One!')
		expect(notes.status.value).toBe('error')
		expect(notify.mock.calls[0][0].message).not.toContain('Retry')

		// Typing on is kept, and not sent to a note that is not there
		await typed(annotation, one, 'One more')
		expect(api.update).toHaveBeenCalledTimes(1)

		await notes.saveAsNew('annotation', readonly(one))
		expect(api.create).toHaveBeenCalledWith('annotation', { space: 'model', point: { x: 0, y: 0, z: 1 }, text: 'One more' })
		expect(one.meta).toMatchObject({ noteId: 100, saveState: 'saved', author: { uid: 'alice' }, replies: [] })
		expect(notes.status.value).toBe('saved')
	})

	test('of a note deleted meanwhile is dropped without asking the server to delete it again', async () => {
		const { annotation, api } = await opened({ update: jest.fn().mockRejectedValue(gone()) })
		const [one] = annotation.items
		await typed(annotation, one, 'One!')
		annotation.userDelete(one)
		expect(api.remove).not.toHaveBeenCalled()
	})

	test.each([
		['a save', async ({ annotation }) => { const [one] = annotation.items; await typed(annotation, one, 'One!'); return one }],
		['its first save', async ({ annotation }) => annotation.userAdd({ point: new THREE.Vector3(), text: 'New' })],
	])('of a note deleted during %s that then fails is not still being saved', async (_what, start) => {
		let refuse
		const held = jest.fn().mockImplementation(() => new Promise((resolve, reject) => { refuse = () => reject(gone()) }))
		const parts = await opened({ update: held, create: held })
		const item = await start(parts)
		expect(parts.notes.status.value).toBe('saving')
		parts.annotation.userDelete(item)
		refuse()
		await jest.advanceTimersByTimeAsync(0)
		expect(parts.notes.status.value).toBe('saved')
		expect(parts.notify).not.toHaveBeenCalled()
	})

	test('and is still waiting when the page is left goes in a request that outlives the page', async () => {
		const { annotation, notes, api } = await opened()
		const [one] = annotation.items
		annotation.userEditText(one, 'One!')
		notes.sendWaiting()
		expect(api.update).toHaveBeenCalledWith(1, { space: 'model', point: { x: 0, y: 0, z: 1 }, text: 'One!' }, { baseText: 'One', leaving: true })
		await jest.advanceTimersByTimeAsync(TEXT_SAVE_DEBOUNCE_MS)
		expect(api.update).toHaveBeenCalledTimes(1)
	})
})

test('deleting a note somebody else has deleted already is no failure', async () => {
	const { annotation, notes, notify } = setup()
	await notes.load(fakeApi({
		list: jest.fn().mockResolvedValue({ canEdit: true, notes: [{ id: 1, type: 'annotation', payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'One' } }], private: [] }),
		remove: jest.fn().mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } })),
	}))
	annotation.userDelete(annotation.items[0])
	await new Promise((resolve) => setTimeout(resolve, 0))
	expect(notify).not.toHaveBeenCalled()
})

test('a reply being written is kept with its note, and goes with the model', async () => {
	const { annotation, notes } = setup()
	const list = jest.fn().mockResolvedValue({ canEdit: true, notes: [{ id: 1, type: 'annotation', payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'One' } }], private: [] })
	await notes.load(fakeApi({ list }))
	notes.threadDraft(readonly(annotation.items[0])).text = 'Half a rep'
	expect(notes.threadDraft(readonly(annotation.items[0])).text).toBe('Half a rep')
	await notes.load(fakeApi({ list }))
	expect(notes.threadDraft(annotation.items[0]).text).toBe('')
})

describe('a text somebody else changed meanwhile', () => {
	const point = { x: 0, y: 0, z: 0 }
	const say = (text) => ({ space: 'model', point, text })
	const conflict = (text) => Object.assign(new Error('409'), { response: { status: 409, data: { code: 'note_changed', note: { id: 1, payload: say(text), mentions: {} } } } })
	/** A server that refuses an edit from another text than it has, as NotesService::update does */
	const opened = async () => {
		const parts = setup()
		const server = { text: 'Two' }
		const api = fakeApi({
			list: jest.fn().mockResolvedValue({ canEdit: true, notes: [{ id: 1, type: 'annotation', payload: say('Two') }], private: [] }),
			update: jest.fn().mockImplementation(async (id, payload, { baseText } = {}) => {
				if (baseText !== undefined && server.text !== baseText && server.text !== payload.text) throw conflict(server.text)
				server.text = payload.text
				return { id }
			}),
		})
		await parts.notes.load(api)
		const [item] = parts.annotation.items
		const typed = async (text) => {
			parts.annotation.userEditText(item, text)
			await jest.advanceTimersByTimeAsync(TEXT_SAVE_DEBOUNCE_MS)
		}
		return { ...parts, api, server, item, typed }
	}

	beforeEach(() => jest.useFakeTimers())
	afterEach(() => jest.useRealTimers())

	test('is not overwritten: both texts are kept, and the person is told', async () => {
		const { server, item, typed, notes, notify, api } = await opened()
		server.text = 'Rewritten by Anna'
		await typed('Two!')

		expect(server.text).toBe('Rewritten by Anna')
		expect(item.text).toBe('Two!')
		expect(item.meta).toMatchObject({ saveState: 'conflict', theirs: { text: 'Rewritten by Anna' } })
		expect(notes.status.value).toBe('error')
		expect(notes.hasUnsaved.value).toBe(true)
		expect(notify).toHaveBeenCalledTimes(1)

		// Typing on waits for the choice
		await typed('Two!!')
		expect(api.update).toHaveBeenCalledTimes(1)
	})

	test('Keep mine saves the text as it is typed by then', async () => {
		const { server, item, typed, notes } = await opened()
		server.text = 'Rewritten by Anna'
		await typed('Two!')
		await typed('Two, as Anna says')
		await notes.keepMine(readonly(item))

		expect(server.text).toBe('Two, as Anna says')
		expect(item.meta).toMatchObject({ saveState: 'saved', theirs: null })
		expect(notes.status.value).toBe('saved')
	})

	test('Keep mine asks again when it was changed once more', async () => {
		const { server, item, typed, notes } = await opened()
		server.text = 'Rewritten by Anna'
		await typed('Two!')
		server.text = 'And by Omar'
		await notes.keepMine(item)
		expect(server.text).toBe('And by Omar')
		expect(item.meta).toMatchObject({ saveState: 'conflict', theirs: { text: 'And by Omar' } })
	})

	test('Use theirs takes it, and the next edit starts from it', async () => {
		const { server, item, typed, notes, api } = await opened()
		server.text = 'Rewritten by Anna'
		await typed('Two!')
		notes.useTheirs(readonly(item))

		expect(item.text).toBe('Rewritten by Anna')
		expect(item.meta).toMatchObject({ saveState: 'saved', theirs: null })
		expect(notes.status.value).toBe('saved')
		expect(api.update).toHaveBeenCalledTimes(1)

		await typed('Rewritten by Anna, and me')
		expect(server.text).toBe('Rewritten by Anna, and me')
	})

	test('one\'s own saves never conflict, though the server is slower than the typing', async () => {
		const { server, item, typed, api, annotation } = await opened()
		const waiting = []
		const answer = api.update.getMockImplementation()
		api.update.mockImplementation((...args) => new Promise((resolve, reject) => {
			waiting.push(() => answer(...args).then(resolve, reject))
		}))
		await typed('Two a')
		await typed('Two ab')
		await typed('Two abc')
		// One at a time, and what was typed meanwhile in one go after it
		expect(waiting).toHaveLength(1)
		waiting.shift()()
		await jest.advanceTimersByTimeAsync(0)
		expect(waiting).toHaveLength(1)
		waiting.shift()()
		await jest.advanceTimersByTimeAsync(0)
		expect(waiting).toHaveLength(0)
		expect(server.text).toBe('Two abc')
		expect(item.meta.saveState).toBe('saved')
		expect(annotation.items).toHaveLength(1)
	})

	test('one\'s own save whose answer was lost is not somebody else\'s', async () => {
		const { server, item, typed, api } = await opened()
		const answer = api.update.getMockImplementation()
		api.update.mockImplementationOnce(async (...args) => {
			await answer(...args)
			throw new Error('Network Error')
		})
		await typed('Two a')
		expect(server.text).toBe('Two a')
		expect(item.meta.saveState).toBe('failed')
		await typed('Two ab')
		expect(server.text).toBe('Two ab')
		expect(item.meta.saveState).toBe('saved')
	})

	test('a page left while a save is under way sends what was typed since, whatever that save did', async () => {
		const { typed, api, annotation, item, notes } = await opened()
		api.update.mockImplementation(() => new Promise(() => {}))
		await typed('Two a')
		notes.sendWaiting()
		expect(api.update).toHaveBeenLastCalledWith(1, say('Two a'), { baseText: 'Two', leaving: true })
		annotation.userEditText(item, 'Two ab')
		notes.sendWaiting()
		expect(api.update).toHaveBeenLastCalledWith(1, say('Two ab'), { baseText: undefined, leaving: true })
	})

	test('a page left while newer text waits for the save under way sends that text, once', async () => {
		const { typed, api, notes } = await opened()
		api.update.mockImplementation(() => new Promise(() => {}))
		await typed('Two a')
		await typed('Two a and b')
		expect(api.update).toHaveBeenCalledTimes(1)
		// A page that closes is hidden first, then put away
		notes.sendWaiting()
		notes.sendWaiting()
		expect(api.update).toHaveBeenCalledTimes(2)
		expect(api.update).toHaveBeenLastCalledWith(1, say('Two a and b'), { baseText: undefined, leaving: true })
	})

	test('a page only hidden while a save is under way goes on saving after it, one at a time', async () => {
		const { server, item, typed, api, notes } = await opened()
		const waiting = []
		const answer = api.update.getMockImplementation()
		api.update.mockImplementation((...args) => new Promise((resolve, reject) => {
			waiting.push(() => answer(...args).then(resolve, reject))
		}))
		await typed('Two a')
		notes.sendWaiting()
		await typed('Two ab')
		expect(waiting).toHaveLength(2)
		waiting.shift()()
		await jest.advanceTimersByTimeAsync(0)
		expect(waiting).toHaveLength(1)
		waiting.shift()()
		await jest.advanceTimersByTimeAsync(0)
		expect(api.update).toHaveBeenLastCalledWith(1, say('Two ab'), { baseText: 'Two a', leaving: false })
		waiting.shift()()
		await jest.advanceTimersByTimeAsync(0)
		expect(server.text).toBe('Two ab')
		expect(item.meta.saveState).toBe('saved')
		expect(notes.status.value).toBe('saved')
	})

	test('a page hidden after an answer was lost still gets the text saved', async () => {
		const { server, typed, api, annotation, item, notes } = await opened()
		const answer = api.update.getMockImplementation()
		api.update.mockImplementationOnce(async (...args) => {
			await answer(...args)
			throw new Error('Network Error')
		})
		await typed('Two a')
		annotation.userEditText(item, 'Two ab')
		notes.sendWaiting()
		await jest.advanceTimersByTimeAsync(0)
		expect(server.text).toBe('Two ab')
		expect(notes.status.value).toBe('saved')
	})

	test.each([
		['changed', () => conflict('Rewritten by Anna'), 'Somebody else has changed this note, so your change was not saved.'],
		['deleted', () => Object.assign(new Error('404'), { response: { status: 404 } }), 'This note has been deleted, so your change was not saved.'],
	])('one %s meanwhile, refused once another file is open, is said with what was typed', async (_what, refusal, reason) => {
		const { api, annotation, item, notes, notify } = await opened()
		api.update.mockRejectedValue(refusal())
		item.meta.mentions = { bob: 'Bob' }
		annotation.userEditText(item, 'Two, says @"bob"')
		notes.leave()
		await jest.advanceTimersByTimeAsync(0)

		expect(notify).toHaveBeenCalledTimes(1)
		expect(notify).toHaveBeenCalledWith({ type: 'error', title: 'Change not saved', message: `${reason}\nTwo, says @Bob`, timeout: 0 })
		// The file open by then has nothing to do with it
		expect(notes.status.value).toBe('idle')
	})
})
