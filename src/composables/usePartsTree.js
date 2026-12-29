/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Parts panel composable
 *
 * The state behind the Parts panel: which rows of the model's tree are showing, which
 * part is chosen, what is hidden, and what the chosen part is (for an IFC element, its
 * properties, read when it is chosen and not before; for a glTF, Rhino, dotbim or FreeCAD
 * part, what its file says about it, from utils/partProperties.js). The tree itself, and what hiding
 * and isolating do to the scene, are in utils/partsTree.js; the tint on the chosen part
 * is utils/partHighlight.js.
 *
 * Everything the panel reads is plain data (`rows`, `selection`, `summary`). The scene's
 * own objects stay out of reactive state, where Vue would wrap them.
 */

import { computed, reactive, ref, shallowRef } from 'vue'
// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { Box3, MathUtils, Vector3 } from 'three'
import { logger } from '../utils/logger.js'
import { VIEWER_CONFIG } from '../config/viewer-config.js'
import { clearRaycastCache, isHelperMesh, raycastObject } from '../utils/modelScaleUtils.js'
import { createPartHighlight } from '../utils/partHighlight.js'
import { createPartsModel, createPartsVisibility, ifcElementOf, ifcTypesOf, isRenderable, isWithPart, needsIfcName, rhinoLayersOf } from '../utils/partsTree.js'
import { applyPartsShown, captureChosen as chosenAsLinked, capturePartsShown, partNumbers, rowsChosen } from '../utils/partsInView.js'
import { partPropertiesOf } from '../utils/partProperties.js'
import { searchable, searchParts } from '../utils/partSearch.js'

/**
 * @param {THREE.Object3D} root - A model
 * @return {boolean} Whether it has IFC elements the loader has not named yet
 */
function needsNames(root) {
	let found = false
	root.traverse((node) => {
		found ||= needsIfcName(node)
	})
	return found
}

/**
 * @param {THREE.Object3D} node - A node
 * @param {THREE.Object3D} root - A node it may be under
 * @return {boolean} Whether `root` is `node` or above it
 */
function isInside(node, root) {
	for (let current = node; current; current = current.parent) {
		if (current === root) {
			return true
		}
	}
	return false
}

/** How far a pointer may move between going down and coming up and still be a click. */
const CLICK_SLOP_PX = 5
// Once a search of a model has taken longer than a frame, every later one waits for this long
// a pause in typing
const SLOW_SEARCH_MS = 16
const TYPING_PAUSE_MS = 150

/**
 * @param {object} [options] - What the viewer supplies
 * @param {() => {camera: THREE.Camera, controls: object}} [options.camera] - The camera and
 *   its orbit controls, to move to a part
 * @param {(position: THREE.Vector3, target: THREE.Vector3, ms: number) => void} [options.animateCamera]
 *   - Moves the camera there, over a time
 * @param {() => ?Blob} [options.sourceFile] - The model's own file, to read an IFC
 *   element's properties from
 * @param {(expressID: number) => Promise<object>} [options.readIfcProperties] - Reads an
 *   IFC element's properties, in place of opening `sourceFile` (a test's)
 * @param {(expressIDs: number[]) => Promise<Map<number, Array>>} [options.indexIfcProperties]
 *   - Reads every IFC element's properties for the filter, in place of opening `sourceFile`
 *   (a test's)
 * @param {(box: THREE.Box3) => void} [options.zoomTo] - Moves the camera to a box, in place
 *   of the viewer's own way (a test's)
 * @return {object} The panel's API
 */
export function usePartsTree({ camera = null, animateCamera = null, sourceFile = null, readIfcProperties = null, indexIfcProperties = null, zoomTo = null } = {}) {
	// Bumped when anything the rows or the summary show has changed
	const revision = ref(0)
	// Bumped when the model is replaced: a search is of one model, and hiding changes no match
	const modelRevision = ref(0)
	const expanded = shallowRef(new Set())
	const filter = ref('')
	// What is searched: the filter's text, once typing pauses on a model slow to search
	const query = ref('')
	let queryTimer = null
	let slowToSearch = false
	// The parts chosen, in the order they were; `selectedId` is the last one chosen, which
	// the list scrolls to, or null once that one is taken out
	const selectedIds = ref([])
	const selectedId = ref(null)
	// Where a Shift choice runs from: the last row chosen by itself or added
	let anchorId = null
	// Whether the list is on screen: a click on the viewport chooses a part only then
	const active = ref(false)
	const ifc = shallowRef({ id: null, state: 'idle', data: null })

	// Whether an IFC model's elements are being named, before the list can show
	const preparing = ref(false)
	// Which model the list is being made for: a model replaced meanwhile is not shown
	let generation = 0

	// Settles when the list for the model being taken over is made: true, or false for a
	// model replaced or cleared first. What a view link hides waits for it
	let ready = Promise.resolve(false)
	let settleReady = () => {}

	let model = null
	// An IFC model's elements by type (ifcTypesOf), or a Rhino model's objects by layer
	// (rhinoLayersOf), listed once when the model is taken over; which of the two it is
	let typeList = []
	const typesKind = ref(null)
	let visibility = null
	let highlight = null
	let sceneRef = null
	let pointerDown = null

	const touch = () => { revision.value += 1 }

	// What the file says about each row chosen so far, worked out once: the selection is
	// made again whenever anything the panel shows changes. A model's rows are its own,
	// so a new model starts with none
	let described = new WeakMap()
	const describedFile = (record) => {
		if (!described.has(record)) {
			described.set(record, partPropertiesOf(record))
		}
		return described.get(record)
	}

	// An IFC model's elements, and every element's properties for the filter to search, read
	// from the file the first time something is typed in it (ifcProperties.js `index`)
	let ifcIds = []
	const propertyIndex = shallowRef({ state: 'idle', map: null })
	// What the filter searches of each row, worked out the first time a search reaches it
	let searchables = new WeakMap()

	/**
	 * @param {PartRecord} record - A row
	 * @return {?Array} What the filter searches of it besides its name: what its file says
	 *   about it, as the panel shows it when it is chosen
	 */
	const propertiesOf = (record) => {
		const element = ifcElementOf(record)
		if (!searchables.has(record)) {
			let own
			if (element) {
				own = element.globalId ? [searchable(t('threedviewer', 'Global ID'), element.globalId)] : []
			} else {
				const file = describedFile(record)
				own = file
					? [...file.facts, ...file.sets.flatMap((set) => set.properties)].map((row) => searchable(row.name, row.value))
					: null
			}
			searchables.set(record, own)
		}
		const own = searchables.get(record)
		// An element drawn with several meshes is a row with a row for each mesh inside it,
		// all with its express ID: the element's own row is the one listed
		const inElement = element && record.parent && ifcElementOf(record.parent)?.expressID === element.expressID
		const read = element && !inElement ? propertyIndex.value.map?.get(element.expressID) : null
		return read ? [own, read] : own
	}

	/**
	 * @param {PartRecord} record - A row
	 * @param {number} posInSet - Its place among its siblings, from 1
	 * @param {number} setSize - How many siblings it has
	 * @param {object} [extra] - Fields that replace the usual ones
	 * @return {object} What the panel draws of it, as plain data
	 */
	const describe = (record, posInSet, setSize, extra = {}) => ({
		id: record.id,
		label: record.label,
		secondary: record.secondary,
		level: record.depth + 1,
		posInSet,
		setSize,
		expandable: record.expandable,
		expanded: record.expandable && expanded.value.has(record.id),
		hidden: visibility.isHidden(record),
		covered: visibility.isCoveredByAncestor(record),
		selected: chosenSet.value.has(record.id),
		isolated: visibility.isIsolated(record),
		parts: record.parts,
		...extra,
	})

	const chosenSet = computed(() => new Set(selectedIds.value))

	const searchResult = computed(() => {
		modelRevision.value
		propertyIndex.value
		if (!model || query.value.trim() === '') {
			return null
		}
		const start = performance.now()
		const result = searchParts(model, query.value, propertiesOf)
		// Kept until the model goes: a quick search, such as one stopped by the limit, can be
		// followed by a slow one
		slowToSearch ||= performance.now() - start > SLOW_SEARCH_MS
		return result
	})

	const rows = computed(() => {
		revision.value
		if (!model) {
			return []
		}
		if (searchResult.value) {
			const { matches } = searchResult.value
			return matches.map(({ record, property }, i) => describe(record, i + 1, matches.length, {
				level: 1,
				expandable: false,
				expanded: false,
				// Where it is, since the tree is not shown
				path: pathLabel(record),
				// The property it was found by; null for a match by name
				matched: property ? { name: property.name, value: property.value } : null,
			}))
		}
		const out = []
		const walk = (siblings) => {
			siblings.forEach((record, i) => {
				out.push(describe(record, i + 1, siblings.length))
				if (record.expandable && expanded.value.has(record.id)) {
					walk(model.childrenOf(record))
				}
			})
		}
		walk(model.topLevel())
		return out
	})

	/**
	 * @param {PartRecord} record - A row
	 * @return {string} The rows it is inside, outermost first
	 */
	function pathLabel(record) {
		const names = []
		for (let row = record.parent; row; row = row.parent) {
			names.unshift(row.label)
		}
		return names.join(' › ')
	}

	const summary = computed(() => {
		revision.value
		return {
			loaded: model !== null,
			preparing: preparing.value,
			parts: model ? model.parts : 0,
			hidden: visibility ? visibility.hiddenCount : 0,
			isolated: visibility ? visibility.isolatedIds.length > 0 : false,
			searching: searchResult.value !== null,
			matches: searchResult.value ? searchResult.value.matches.length : 0,
			truncated: searchResult.value ? searchResult.value.truncated : false,
			// Whether an IFC model's properties are being read for the filter, or could not be
			propertySearch: propertyIndex.value.state,
		}
	})

	const selection = computed(() => {
		revision.value
		const record = model && selectedIds.value.length === 1 ? model.get(selectedIds.value[0]) : null
		if (!record) {
			return null
		}
		const element = ifcElementOf(record)
		return {
			id: record.id,
			label: record.label,
			secondary: record.secondary,
			kind: record.expandable ? 'group' : 'part',
			parts: record.parts,
			path: pathLabel(record),
			hidden: visibility.isHidden(record),
			covered: visibility.isCoveredByAncestor(record),
			isolated: visibility.isIsolated(record),
			ifc: element
				? {
					type: element.typeLabel || '',
					name: element.name || '',
					storey: element.storey || '',
					globalId: element.globalId || '',
					state: ifc.value.id === record.id ? ifc.value.state : 'idle',
					sets: ifc.value.id === record.id && ifc.value.data ? ifc.value.data.sets : [],
				}
				: null,
			file: element ? null : describedFile(record),
		}
	})

	const recordOf = (id) => (model && id ? model.get(id) : null)

	/**
	 * @param {string|string[]} ids - A row's id, or several
	 * @return {PartRecord[]} Their rows that are in the model, outermost first
	 */
	const recordsOf = (ids) => (Array.isArray(ids) ? ids : [ids])
		.map(recordOf)
		.filter(Boolean)
		.sort((a, b) => a.depth - b.depth)

	/**
	 * @param {PartRecord} record - A row
	 * @return {boolean} Whether it, or a row it is inside, is isolated
	 */
	const isInsideIsolated = (record) => {
		for (let row = record; row; row = row.parent) {
			if (visibility.isIsolated(row)) {
				return true
			}
		}
		return false
	}

	/**
	 * @param {PartRecord[]} records - Rows
	 * @return {boolean} Whether what is isolated is these rows: each is isolated or inside
	 *   a row that is, and each row isolated is one of them
	 */
	const isolationIs = (records) => {
		const isolatedIds = visibility ? visibility.isolatedIds : []
		const given = new Set(records.map((record) => record.id))
		return records.length > 0 && isolatedIds.length > 0
			&& records.every(isInsideIsolated)
			&& isolatedIds.every((id) => given.has(id))
	}

	/** How many names the panel lists of the parts chosen. */
	const NAMES_SHOWN = 10

	// The parts chosen, for the buttons that act on them all and the list of their names
	const chosen = computed(() => {
		revision.value
		const records = model ? selectedIds.value.map((id) => model.get(id)).filter(Boolean) : []
		return {
			count: records.length,
			ids: records.map((record) => record.id),
			names: records.slice(0, NAMES_SHOWN).map((record) => record.label),
			more: Math.max(0, records.length - NAMES_SHOWN),
			// Every one is hidden, by itself or by a row above it: the button shows them
			hidden: records.length > 0 && records.every((record) => visibility.isHidden(record) || visibility.isCoveredByAncestor(record)),
			// Every one is under a hidden row: neither Hide nor Show can do anything
			covered: records.length > 0 && records.every((record) => visibility.isCoveredByAncestor(record)),
			isolated: isolationIs(records),
		}
	})

	/**
	 * The parts chosen, for an export of only them: each chosen row's outermost node, which
	 * holds all the row stands for.
	 *
	 * @return {THREE.Object3D[]}
	 */
	const chosenNodes = () => (model ? selectedIds.value.map((id) => model.get(id)?.head).filter(Boolean) : [])

	/**
	 * The parts chosen, each for a file of its own: each row's outermost node and its label,
	 * in the order chosen, leaving out a row inside another chosen one (written with it).
	 *
	 * @return {Array<{node: THREE.Object3D, label: string}>} The parts
	 */
	const chosenParts = () => {
		const records = model ? selectedIds.value.map((id) => model.get(id)).filter((record) => record?.head) : []
		const heads = new Set(records.map((record) => record.head))
		const inside = (node) => {
			for (let above = node.parent; above; above = above.parent) {
				if (heads.has(above)) {
					return true
				}
			}
			return false
		}
		return records.filter((record) => !inside(record.head)).map((record) => ({ node: record.head, label: record.label ?? '' }))
	}

	/** Re-tint the chosen part, after it or what covers it has changed. */
	const refreshHighlight = () => {
		highlight?.refresh()
		clearRaycastCache()
	}

	// What an IFC file says about its elements, read from the model's own file, which is
	// opened the first time the list is shown for the model and freed when the model goes
	let opening = null
	const getReader = () => {
		if (!opening) {
			const file = sourceFile ? sourceFile() : null
			if (!file) {
				return Promise.reject(new Error('There is no IFC file to read from'))
			}
			const attempt = import('../loaders/ifcProperties.js').then(({ openIfcProperties }) => openIfcProperties(file))
			opening = attempt
			// Tried again next time, unless another model's file has been opened since
			attempt.catch(() => {
				if (opening === attempt) {
					opening = null
				}
			})
		}
		return opening
	}
	const readProperties = readIfcProperties ?? (async (expressID) => (await getReader()).read(expressID))
	const closeProperties = () => {
		const pending = opening
		opening = null
		pending?.then((reader) => reader.dispose(), () => {})
	}

	/** Read an IFC model's properties for the filter, once a search needs them. */
	const indexProperties = () => {
		if (propertyIndex.value.state !== 'idle' || ifcIds.length === 0 || !(indexIfcProperties || sourceFile)) {
			return
		}
		const token = generation
		propertyIndex.value = { state: 'reading', map: null }
		const read = indexIfcProperties ?? (async (ids) => (await getReader()).index(ids))
		read(ifcIds).then(
			(map) => {
				if (token === generation) {
					propertyIndex.value = { state: 'ready', map }
				}
			},
			(error) => {
				logger.warn('usePartsTree', 'Could not read the IFC properties to search', error)
				if (token === generation) {
					propertyIndex.value = { state: 'failed', map: null }
				}
			},
		)
	}

	/**
	 * Move the camera to a box, keeping the direction it looks from. Reset View keeps
	 * going back to where the whole model was framed.
	 *
	 * @param {THREE.Box3} box - The part, in the scene
	 */
	const moveCameraTo = (box) => {
		const view = camera ? camera() : null
		if (!view?.camera || !view.controls || !animateCamera) {
			return
		}
		const { camera: cam, controls } = view
		const center = box.getCenter(new Vector3())
		const size = box.getSize(new Vector3())
		const radius = Math.max(size.length() / 2, 1e-6)
		const direction = cam.position.clone().sub(controls.target)
		if (direction.lengthSq() < 1e-12) {
			direction.set(1, 1, 1)
		}
		direction.normalize()
		let distance
		if (cam.isOrthographicCamera) {
			distance = Math.max(cam.position.distanceTo(controls.target), radius * 2)
			cam.zoom = VIEWER_CONFIG.camera.orthographic.frustumSize / (Math.max(size.x, size.y, size.z, 1e-6) * 1.3)
		} else {
			distance = (radius / Math.sin(MathUtils.degToRad(cam.fov) / 2)) * 1.2
		}
		// The rest of the model stays inside the clipping range
		cam.near = Math.min(cam.near, distance / 100)
		cam.far = Math.max(cam.far, distance * 100)
		cam.updateProjectionMatrix()
		animateCamera(center.clone().addScaledVector(direction, distance), center, 400)
	}

	const isOnlyChoice = (id) => selectedIds.value.length === 1 && selectedIds.value[0] === id

	const loadIfc = async (record) => {
		const element = ifcElementOf(record)
		if (!element || !(readIfcProperties || sourceFile)) {
			ifc.value = { id: record?.id ?? null, state: 'none', data: null }
			return
		}
		ifc.value = { id: record.id, state: 'loading', data: null }
		try {
			const data = await readProperties(element.expressID)
			if (isOnlyChoice(record.id)) {
				ifc.value = { id: record.id, state: data && data.sets.length > 0 ? 'ready' : 'none', data }
				touch()
			}
		} catch (error) {
			logger.warn('usePartsTree', 'Reading IFC properties failed', error)
			if (isOnlyChoice(record.id)) {
				ifc.value = { id: record.id, state: 'error', data: null }
				touch()
			}
		}
	}

	/**
	 * @param {string[]} ids - The parts now chosen
	 * @param {?string} last - The one the list scrolls to
	 */
	const choose = (ids, last) => {
		selectedIds.value = ids
		selectedId.value = last
		if (ids.length === 0) {
			anchorId = null
			highlight?.clear()
		} else {
			// A row inside another chosen row is tinted with it, once
			const chosenIds = new Set(ids)
			const outermost = ids.map((id) => model.get(id)).filter((record) => {
				for (let row = record?.parent; row; row = row.parent) {
					if (chosenIds.has(row.id)) {
						return false
					}
				}
				return Boolean(record)
			})
			highlight.show(outermost.flatMap((record) => model.renderablesOf(record)))
		}
		ifc.value = { id: null, state: 'idle', data: null }
		touch()
		if (ids.length === 1) {
			loadIfc(model.get(ids[0]))
		}
	}

	/**
	 * Choose a part, or none; or add one to the parts chosen, or take it out; or choose
	 * every row from the last one chosen to this one, in the list as it is shown.
	 *
	 * @param {?string} id - A row's id
	 * @param {'only'|'toggle'|'range'} [mode] - How: this part alone (the default), added
	 *   or taken out, or a run of rows
	 */
	// The panel is choosing several by touch: a tap on the model adds, as Ctrl does
	let addingByTouch = false

	const select = (id, mode = 'only') => {
		const record = recordOf(id)
		if (!record) {
			if (mode === 'only') {
				choose([], null)
			}
			return
		}
		if (mode === 'toggle') {
			if (chosenSet.value.has(record.id)) {
				// A chosen row above it would still hold it in Hide and Isolate: it goes too
				const above = new Set()
				for (let row = record.parent; row; row = row.parent) {
					above.add(row.id)
				}
				const rest = selectedIds.value.filter((other) => other !== record.id && !above.has(other))
				// Shift runs through the rows listed: from the last chosen that is, as every match
				// of a filter can be chosen and only the first are listed
				const listed = new Set(rows.value.map((row) => row.id))
				anchorId = null
				for (let i = rest.length - 1; i >= 0 && anchorId === null; i--) {
					if (listed.has(rest[i])) {
						anchorId = rest[i]
					}
				}
				// The list stays where the row was taken out: it follows the last one
				// chosen only while that one still is
				choose(rest, selectedId.value === record.id ? null : selectedId.value)
			} else {
				anchorId = record.id
				choose([...selectedIds.value, record.id], record.id)
			}
			return
		}
		if (mode === 'range') {
			const listed = rows.value.map((row) => row.id)
			const from = listed.indexOf(anchorId)
			const to = listed.indexOf(record.id)
			if (from >= 0 && to >= 0) {
				choose(listed.slice(Math.min(from, to), Math.max(from, to) + 1), record.id)
				return
			}
		}
		anchorId = record.id
		choose([record.id], record.id)
	}

	/**
	 * Choose every row in the list as it is shown: every match of a filter, those past the
	 * rows listed too, or the rows of the tree that are open. No row is the last one chosen,
	 * so the list stays where it is; a Shift choice afterwards runs from the first row. With
	 * nothing listed, nothing changes.
	 */
	const selectAll = () => {
		const found = searchResult.value
		// The list stops at the first matches, so typing stays quick; the rest are found now
		const matches = found?.truncated ? searchParts(model, query.value, propertiesOf, Infinity).matches : found?.matches
		const ids = matches ? matches.map(({ record }) => record.id) : rows.value.map((row) => row.id)
		if (ids.length === 0) {
			return
		}
		anchorId = ids[0]
		choose(ids, null)
	}

	/**
	 * Open the rows above a part so its own is in the list.
	 *
	 * @param {PartRecord[]} path - Rows from the first level to the part
	 */
	const reveal = (path) => {
		const next = new Set(expanded.value)
		path.slice(0, -1).forEach((record) => next.add(record.id))
		expanded.value = next
	}

	const toggleExpanded = (id, open) => {
		const record = recordOf(id)
		if (!record || !record.expandable) {
			return
		}
		const next = new Set(expanded.value)
		const want = open === undefined ? !next.has(id) : open
		if (want) {
			next.add(id)
		} else {
			next.delete(id)
		}
		expanded.value = next
	}

	/**
	 * Hide a row, or several; when every one is hidden already, show them.
	 *
	 * @param {string|string[]} ids - A row's id, or several
	 */
	const toggleHidden = (ids) => {
		const records = recordsOf(ids)
		if (records.length === 0) {
			return
		}
		const show = records.every((record) => visibility.isHidden(record) || visibility.isCoveredByAncestor(record))
		let changed = false
		// Outermost first: a row shown uncovers the rows inside it, and a row hidden
		// covers them
		records.forEach((record) => {
			if (show || !visibility.isCoveredByAncestor(record)) {
				changed = visibility.setHidden(record, !show) || changed
			}
		})
		if (changed) {
			refreshHighlight()
			touch()
		}
	}

	/**
	 * Show only a row, or several; when it is those that are isolated, show what was
	 * showing before.
	 *
	 * @param {string|string[]} ids - A row's id, or several
	 */
	const isolate = (ids) => {
		const records = recordsOf(ids)
		if (records.length === 0) {
			return
		}
		if (isolationIs(records)) {
			visibility.unisolate()
		} else {
			visibility.isolate(records)
		}
		refreshHighlight()
		touch()
	}

	/**
	 * An IFC model's element types, or a Rhino model's layers: each with how many elements
	 * or objects it has and how many of them are shown, read from the elements themselves, so it is never out of step with
	 * Hide, Show all, isolating or a view link.
	 */
	const types = computed(() => {
		revision.value
		return typeList.map(({ label, nodes }) => ({
			label,
			count: nodes.length,
			shown: nodes.reduce((n, node) => n + (node.visible ? 1 : 0), 0),
		}))
	})

	/**
	 * Hide or show every element of an IFC type, or every object on a Rhino layer, as Hide
	 * does each.
	 *
	 * @param {string} label - The type or layer
	 * @param {boolean} hidden - The state to put them in
	 */
	const setTypeHidden = (label, hidden) => {
		const type = typeList.find((entry) => entry.label === label)
		if (type && visibility?.setNodesHidden(type.nodes, hidden)) {
			refreshHighlight()
			touch()
		}
	}

	const showAll = () => {
		visibility?.showAll()
		refreshHighlight()
		touch()
	}

	/** @param {string|string[]} ids - A row's id, or several, to frame together */
	const zoomToPart = (ids) => {
		const box = new Box3()
		recordsOf(ids).forEach((record) => model.renderablesOf(record).forEach((node) => {
			if (node.visible) {
				box.expandByObject(node)
			}
		}))
		if (!box.isEmpty()) {
			(zoomTo ?? moveCameraTo)(box)
		}
	}

	const setFilter = (text) => {
		filter.value = typeof text === 'string' ? text : ''
		clearTimeout(queryTimer)
		queryTimer = null
		if (filter.value.trim() === '' || !slowToSearch) {
			query.value = filter.value
		} else {
			queryTimer = setTimeout(() => {
				queryTimer = null
				query.value = filter.value
			}, TYPING_PAUSE_MS)
		}
		if (filter.value.trim() !== '') {
			indexProperties()
		}
	}

	/**
	 * Take over a newly loaded model.
	 *
	 * @param {THREE.Object3D} root - The model
	 * @param {THREE.Scene} scene - Where the tint is drawn
	 * @param {?function(): void} [beforeList] - Called just before the list is made, which is
	 *   after an IFC model's file is read
	 */
	const init = (root, scene, beforeList = null) => {
		clear()
		if (!root) {
			return
		}
		const token = ++generation
		ready = new Promise((resolve) => { settleReady = resolve })
		// A view link numbers the parts in the file's order: given now, before an IFC
		// model is grouped by storey (utils/partsInView.js)
		partNumbers(root)
		if (sourceFile && needsNames(root)) {
			// An IFC model is drawn from its geometry alone: its elements are named, and
			// grouped by storey, from the file, before the list shows
			preparing.value = true
			getReader()
				.then(async (reader) => {
					const ids = new Set()
					root.traverse((node) => { if (node.isMesh && Number.isFinite(node.userData?.ifc?.expressID)) ids.add(node.userData.ifc.expressID) })
					const { applyIfcStructure } = await import('../loaders/ifcStructure.js')
					applyIfcStructure(root, reader.describe(ids))
				})
				.catch((error) => logger.warn('usePartsTree', 'Could not name the IFC elements', error))
				.finally(() => {
					if (token === generation) {
						preparing.value = false
						beforeList?.()
						startModel(root, scene)
					}
				})
			return
		}
		beforeList?.()
		startModel(root, scene)
	}

	const startModel = (root, scene) => {
		sceneRef = scene
		model = createPartsModel(root)
		visibility = createPartsVisibility(model)
		ifcIds = []
		root.traverse((node) => {
			if (Number.isFinite(node.userData?.ifc?.expressID)) {
				ifcIds.push(node.userData.ifc.expressID)
			}
		})
		ifcIds = [...new Set(ifcIds)]
		typeList = ifcTypesOf(root)
		typesKind.value = typeList.length > 0 ? 'ifc' : null
		if (typeList.length === 0) {
			typeList = rhinoLayersOf(root)
			typesKind.value = typeList.length > 0 ? 'layers' : null
		}
		highlight = createPartHighlight(scene)
		// Collapsed, except that a model with a single first row opens on its children
		const first = model.topLevel()
		if (first.length === 1 && first[0].expandable) {
			expanded.value = new Set([first[0].id])
		}
		modelRevision.value += 1
		touch()
		settleReady(true)
	}

	/** Forget the model, putting back whatever was hidden. */
	function clear() {
		settleReady(false)
		typeList = []
		typesKind.value = null
		generation++
		preparing.value = false
		closeProperties()
		highlight?.dispose()
		visibility?.dispose()
		highlight = null
		visibility = null
		model = null
		sceneRef = null
		selectedIds.value = []
		selectedId.value = null
		anchorId = null
		expanded.value = new Set()
		filter.value = ''
		clearTimeout(queryTimer)
		queryTimer = null
		query.value = ''
		slowToSearch = false
		ifc.value = { id: null, state: 'idle', data: null }
		described = new WeakMap()
		searchables = new WeakMap()
		ifcIds = []
		propertyIndex.value = { state: 'idle', map: null }
		clearRaycastCache()
		modelRevision.value += 1
		touch()
	}

	/**
	 * A click on the viewport chooses the part under it, or none where there is none.
	 * A drag that ends over the model is the camera moving, not a choice.
	 *
	 * @param {PointerEvent} event - The press
	 */
	const notePointerDown = (event) => {
		pointerDown = { x: event.clientX, y: event.clientY }
	}

	/**
	 * With Ctrl, ⌘ or Shift held, the part under the click is added to the parts chosen, or
	 * taken out, and a click on nothing changes nothing.
	 *
	 * @param {MouseEvent} event - The click
	 * @param {THREE.Camera} camera - The camera drawn through
	 * @return {boolean} Whether it was taken as a choice
	 */
	const handleClick = (event, camera) => {
		if (!model || !sceneRef || !camera) {
			return false
		}
		const start = pointerDown
		pointerDown = null
		if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP_PX) {
			return false
		}
		const hit = raycastObject(event, camera, sceneRef, {
			filterMesh: (mesh) => (isRenderable(mesh) || isWithPart(mesh)) && !isHelperMesh(mesh) && isInside(mesh, model.root),
			recursive: false,
			useCache: false,
			maxDistance: Infinity,
		})
		const path = hit ? model.pathTo(hit) : null
		const adding = addingByTouch || Boolean(event.ctrlKey || event.metaKey || event.shiftKey)
		if (!path) {
			if (!adding) {
				select(null)
			}
			return true
		}
		reveal(path)
		select(path[path.length - 1].id, adding ? 'toggle' : 'only')
		return true
	}

	/**
	 * @param {boolean} on - Whether the panel is choosing several by touch, where a tap on
	 *   the model adds a part or takes it out, as a Ctrl-click does
	 */
	const setAdding = (on) => {
		addingByTouch = on
	}

	/**
	 * @param {boolean} on - Whether the panel's list is on screen. When it goes, so does
	 *   the tint on the part that was chosen.
	 */
	const setActive = (on) => {
		active.value = on
		if (!on && selectedIds.value.length > 0) {
			select(null)
		}
	}

	/**
	 * Which parts are drawn, for a view link, while the user has hidden or isolated any.
	 *
	 * @return {?{count: number, runs: number[]}} null while nothing is hidden
	 */
	const captureParts = () => {
		if (!model || !visibility || (visibility.hiddenCount === 0 && visibility.isolatedIds.length === 0)) {
			return null
		}
		return capturePartsShown(model.root)
	}

	/**
	 * Show what a view link shows, once the list for the model is made.
	 *
	 * @param {{count: number, runs: number[]}} shown - The link's parts
	 * @return {Promise<?boolean>} Whether anything was hidden; null when the model was
	 *   replaced first, or has other parts than the link was made for
	 */
	const applyParts = async (shown) => {
		const token = generation
		if (!(await ready) || token !== generation || !model) {
			return null
		}
		const changed = applyPartsShown(model, visibility, shown)
		if (changed) {
			refreshHighlight()
			touch()
		}
		return changed
	}

	/**
	 * The rows chosen, for a view link, in the order chosen.
	 *
	 * @return {?{count: number, rows: number[][]}} null while nothing is chosen
	 */
	const captureChosen = () => {
		if (!model || selectedIds.value.length === 0) {
			return null
		}
		const records = selectedIds.value.map(recordOf).filter(Boolean)
		return chosenAsLinked(model.root, records, (record) => model.renderablesOf(record))
	}

	/**
	 * Choose what a view link chose, once the list for the model is made: the rows opened up
	 * to, the last one the row shown, as a click would leave it.
	 *
	 * @param {{count: number, rows: number[][]}} chosen - The link's rows chosen
	 * @return {Promise<?boolean>} Whether anything was chosen; null when the model was
	 *   replaced first, or has other parts than the link was made for
	 */
	const applyChosen = async (chosen) => {
		const token = generation
		if (!(await ready) || token !== generation || !model) {
			return null
		}
		const records = rowsChosen(model, chosen)
		if (!records) {
			return null
		}
		if (records.length === 0) {
			return false
		}
		// Opened up to through the rows above each, as found
		records.forEach((record) => {
			const path = []
			for (let row = record; row; row = row.parent) {
				path.unshift(row)
			}
			reveal(path)
		})
		const ids = [...new Set(records.map((record) => record.id))]
		anchorId = ids[ids.length - 1]
		choose(ids, ids[ids.length - 1])
		return true
	}

	/** @return {number} A token for `resume`; the parts are all shown until then */
	const suspend = () => (visibility ? visibility.suspend() : -1)

	/** @param {number} token - What `suspend` returned */
	const resume = (token) => {
		if (visibility) {
			visibility.resume(token)
		}
	}

	return reactive({
		rows,
		summary,
		chosenNodes,
		chosenParts,
		selection,
		chosen,
		filter,
		selectedIds,
		selectedId,
		active,
		setActive,
		setAdding,
		init,
		clear,
		dispose: clear,
		select,
		selectAll,
		toggleExpanded,
		toggleHidden,
		isolate,
		showAll,
		types,
		typesKind,
		setTypeHidden,
		zoomToPart,
		setFilter,
		notePointerDown,
		handleClick,
		suspend,
		resume,
		captureParts,
		applyParts,
		captureChosen,
		applyChosen,
	})
}
