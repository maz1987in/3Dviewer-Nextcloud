/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which parts a view link shows (utils/viewLink.js, its `parts`).
 *
 * Every mesh, line and points of a model has a number: its place in the order the file
 * holds them. A link says which numbers are drawn, as runs along them, drawn first:
 * `[2, 1, 4]` is two drawn, one hidden, four drawn. An isolated part, or a few parts
 * hidden, is a handful of numbers whatever the size of the model, since a part's meshes
 * sit together in the file.
 *
 * The numbers are given the first time a model is asked for them and kept: Parts groups an
 * IFC model by storey when it first lists it, which moves its meshes, and the numbers must
 * still be the file's own order, which is also what the light viewer sees, since it never
 * groups. A part's place in the tree would not do: it differs between a viewer that has
 * grouped the model and one that has not.
 *
 * A file changed since the link was made is told by its count of parts: when that differs,
 * the link's parts are not applied, since its numbers would name other parts.
 *
 * Plain module, no Vue and no DOM.
 */

import { isRenderable, isWithPart, NOT_DRAWN_LAYER } from './partsTree.js'
import { setHiddenByViewer } from './viewerHidden.js'

// model's root -> its parts, in the order they were numbered
const numbered = new WeakMap()

/**
 * A model's parts, by number. Numbered on the first call and kept for the model.
 *
 * @param {THREE.Object3D} root - The model
 * @return {THREE.Object3D[]} Its meshes, lines and points; a part's number is its index
 */
export function partNumbers(root) {
	if (!numbered.has(root)) {
		const parts = []
		root.traverse((node) => {
			if (isRenderable(node)) {
				parts.push(node)
			}
		})
		numbered.set(root, parts)
	}
	return numbered.get(root)
}

/**
 * @param {boolean[]} flags - Whether each part is drawn, by number
 * @return {number[]} Runs of drawn and hidden parts, drawn first; no empty run at the end
 */
export function runsOf(flags) {
	const runs = []
	let want = true
	let length = 0
	for (const flag of flags) {
		if (flag === want) {
			length += 1
		} else {
			runs.push(length)
			want = !want
			length = 1
		}
	}
	runs.push(length)
	return runs
}

/**
 * @param {number[]} runs - From `runsOf`
 * @param {number} count - How many parts there are
 * @return {?boolean[]} Whether each part is drawn; null when the runs don't add up to it
 */
export function flagsOf(runs, count) {
	const total = runs.reduce((sum, run) => sum + run, 0)
	if (total !== count) {
		return null
	}
	const flags = new Array(count)
	let at = 0
	runs.forEach((run, i) => {
		flags.fill(i % 2 === 0, at, at + run)
		at += run
	})
	return flags
}

/**
 * @param {THREE.Object3D} node - A part
 * @param {THREE.Object3D} root - The model it is in
 * @return {boolean} Whether a camera draws it: it and everything above it visible, and its
 *   own geometry not moved off the drawn layer, as isolating a part inside it does
 */
function isDrawn(node, root) {
	if (!node.layers.isEnabled(0)) {
		return false
	}
	for (let current = node; current; current = current.parent) {
		if (!current.visible) {
			return false
		}
		if (current === root) {
			break
		}
	}
	return true
}

/**
 * Which of a model's parts are drawn, as a link holds it.
 *
 * @param {THREE.Object3D} root - The model
 * @return {?{count: number, runs: number[]}} null when every part is drawn
 */
export function capturePartsShown(root) {
	const parts = partNumbers(root)
	const flags = parts.map((node) => isDrawn(node, root))
	if (flags.every(Boolean)) {
		return null
	}
	return { count: parts.length, runs: runsOf(flags) }
}

/**
 * What a link's parts say of this model, part by part.
 *
 * @param {THREE.Object3D} root - The model
 * @param {{count: number, runs: number[]}} shown - A link's parts
 * @return {?Map<THREE.Object3D, boolean>} Whether each part is to be drawn; null when the
 *   model has another number of parts than the link was made for
 */
export function wantedParts(root, shown) {
	const parts = partNumbers(root)
	const flags = shown && parts.length === shown.count ? flagsOf(shown.runs, shown.count) : null
	if (!flags) {
		return null
	}
	return new Map(parts.map((node, i) => [node, flags[i]]))
}

/**
 * Hide what a link hides, for a viewer without the Parts panel (the light viewer). A node
 * with nothing in it to show is hidden whole; a mesh that holds a part to show keeps
 * `visible`, and only its own geometry is left out, as isolating does.
 *
 * @param {THREE.Object3D} root - The model
 * @param {{count: number, runs: number[]}} shown - A link's parts
 * @return {?(() => void)} Shows everything again; null when nothing was hidden, or the model is
 *   not the one the link was made for
 */
export function hidePartsOf(root, shown) {
	const want = wantedParts(root, shown)
	if (!want) {
		return null
	}
	// node -> how many parts to show are in it, itself included. Children come after their
	// parent in `traverse`'s order, so summing it backwards counts each subtree once; no
	// recursion, which a deep assembly would overflow
	const keep = new Map()
	const order = []
	root.traverse((node) => order.push(node))
	for (let i = order.length - 1; i >= 0; i--) {
		const node = order[i]
		const own = want.get(node) === true ? 1 : 0
		keep.set(node, (keep.get(node) ?? 0) + own)
		if (node !== root && node.parent) {
			keep.set(node.parent, (keep.get(node.parent) ?? 0) + keep.get(node))
		}
	}

	const hidden = []
	const offLayers = new Map()
	const stack = [root]
	while (stack.length > 0) {
		const node = stack.pop()
		if (!want.has(node) && node.children.length > 0 && node.children.every(isWithPart)) {
			// A drawing's layer of masks alone, which has no part a link could name
			continue
		}
		if (keep.get(node) === 0) {
			if (node.visible) {
				setHiddenByViewer(node, true)
				hidden.push(node)
			}
			continue
		}
		if (want.get(node) === false) {
			offLayers.set(node, node.layers.mask)
			node.layers.set(NOT_DRAWN_LAYER)
		}
		// One at a time: a group can hold more parts than a call takes arguments
		for (const child of node.children) {
			// What has no number is shown and hidden with what it is under
			if (!isWithPart(child)) {
				stack.push(child)
			}
		}
	}

	if (hidden.length === 0 && offLayers.size === 0) {
		return null
	}
	return () => {
		hidden.forEach((node) => setHiddenByViewer(node, false))
		offLayers.forEach((mask, node) => { node.layers.mask = mask })
	}
}

/**
 * Show what a link shows through the Parts panel's own hiding (`createPartsVisibility`),
 * so its rows, Isolate and Show all are as the sender left them. The deepest row holding
 * every part to show is isolated, when there is something outside it to hide; inside it,
 * a row with nothing to show is hidden, and a row with some is opened up. A mesh not
 * drawn while parts it holds are, as isolating several of them leaves it, is said by
 * isolating those parts' rows together; any other mesh hidden while a part it holds is
 * shown is the one thing rows cannot say, and it stays shown.
 *
 * @param {object} model - From `createPartsModel`
 * @param {object} visibility - From `createPartsVisibility`
 * @param {{count: number, runs: number[]}} shown - A link's parts
 * @return {?boolean} Whether anything was hidden; null when the model is not the one the
 *   link was made for, which is then left as it is
 */
export function applyPartsShown(model, visibility, shown) {
	const want = wantedParts(model.root, shown)
	if (!want) {
		return null
	}
	visibility.showAll()
	const root = model.root

	// row -> how many of its parts are to show, and how many shown now are to hide
	const tallies = new Map()
	const tally = (record) => {
		if (!tallies.has(record.id)) {
			let show = 0
			let hide = 0
			model.renderablesOf(record).forEach((node) => {
				if (want.get(node) === true) {
					show += 1
				} else if (isDrawn(node, root)) {
					hide += 1
				}
			})
			tallies.set(record.id, { show, hide })
		}
		return tallies.get(record.id)
	}
	const toHide = model.topLevel().reduce((sum, record) => sum + tally(record).hide, 0)
	if (toHide === 0) {
		return false
	}

	// The rows to isolate. A row holding every part to show is isolated whole, or the one
	// row inside it that holds them all, and so on down. A row whose own mesh is not drawn
	// cannot be isolated whole: the rows inside it that hold parts to show are, together
	const ownUndrawn = (record) => record.chain.some((node) => want.get(node) === false)
	const holdingIn = (records) => records.filter((record) => tally(record).show > 0)
	const rowsFor = (record) => {
		// A part to show in the row's own chain (a mesh holding others) is in no one child
		if (!record.expandable || record.chain.some((node) => want.get(node) === true)) {
			return [record]
		}
		const holding = holdingIn(model.childrenOf(record))
		if (ownUndrawn(record)) {
			return holding.flatMap(rowsFor)
		}
		return holding.length === 1 ? rowsFor(holding[0]) : [record]
	}
	const top = holdingIn(model.topLevel())
	const rows = top.length === 1
		? rowsFor(top[0])
		: top.flatMap((record) => (ownUndrawn(record) ? rowsFor(record) : [record]))
	// What isolating them draws without its own geometry: the meshes above them
	let undrawnAbove = false
	let drawnAbove = false
	rows.forEach((record) => {
		for (let node = record.head.parent; node; node = node.parent) {
			if (isRenderable(node)) {
				undrawnAbove = undrawnAbove || want.get(node) === false
				drawnAbove = drawnAbove || want.get(node) === true
			}
			if (node === root) {
				break
			}
		}
	})
	const isolating = rows.length > 0 && !drawnAbove
		&& (undrawnAbove || (rows.length === 1 && toHide > tally(rows[0]).hide))
	if (isolating) {
		visibility.isolate(rows)
	}

	const hideIn = (records) => records.forEach((record) => {
		const { show, hide } = tally(record)
		if (hide === 0) {
			return
		}
		if (show === 0) {
			visibility.setHidden(record, true)
		} else if (record.expandable) {
			hideIn(model.childrenOf(record))
		}
	})
	if (isolating) {
		rows.forEach((record) => hideIn(record.expandable ? model.childrenOf(record) : []))
	} else {
		hideIn(model.topLevel())
	}
	return true
}

/**
 * The most numbers a link's rows chosen take: about 3 KB of a link, well inside the 8 KB a
 * web server takes in a request's first line, with the camera and the parts hidden beside it.
 */
export const MAX_LINKED_CHOSEN = 300

/**
 * The rows chosen in Parts, as a link names them: each by the numbers of its parts, as runs
 * along them with the parts in it first (`[0, 3, 2]` is parts 3 and 4), with no run after
 * the last part in it. A part's meshes sit together in the file, so a row is a few numbers.
 *
 * @param {THREE.Object3D} root - The model
 * @param {object[]} records - The rows chosen, in the order chosen
 * @param {function(object): THREE.Object3D[]} renderablesOf - A row's parts
 * @return {?{count: number, rows: number[][]}} null with nothing chosen, or more than a
 *   link can carry (`MAX_LINKED_CHOSEN`): the link then keeps the rest of the view
 */
export function captureChosen(root, records, renderablesOf) {
	const parts = partNumbers(root)
	const numberOf = new Map(parts.map((node, i) => [node, i]))
	const rows = records.map((record) => {
		const numbers = renderablesOf(record).map((node) => numberOf.get(node)).filter((n) => n !== undefined).sort((a, b) => a - b)
		const runs = []
		let at = 0
		for (let i = 0; i < numbers.length;) {
			let end = i
			while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) {
				end += 1
			}
			// The parts before it not in the row; a first run of none in it, if it starts later
			if (numbers[i] > at) {
				if (runs.length === 0) {
					runs.push(0)
				}
				runs.push(numbers[i] - at)
			}
			runs.push(end - i + 1)
			at = numbers[end] + 1
			i = end + 1
		}
		return runs
	}).filter((runs) => runs.length > 0)
	const numbers = rows.reduce((sum, runs) => sum + 1 + runs.length, 1)
	return rows.length > 0 && numbers <= MAX_LINKED_CHOSEN ? { count: parts.length, rows } : null
}

/**
 * The rows a link chose, found in this model: for each, the outermost row whose parts are
 * exactly the link's set. A set no one row is, is left out.
 *
 * @param {object} model - From `createPartsModel`
 * @param {{count: number, rows: number[][]}} chosen - A link's rows chosen
 * @return {?object[]} The rows, in the link's order; null when the model has another number
 *   of parts than the link was made for
 */
export function rowsChosen(model, chosen) {
	const parts = partNumbers(model.root)
	if (!chosen || parts.length !== chosen.count) {
		return null
	}
	return chosen.rows.map((runs) => {
		const members = []
		let at = 0
		runs.forEach((run, i) => {
			if (i % 2 === 0) {
				for (let k = 0; k < run; k++) {
					members.push(parts[at + k])
				}
			}
			at += run
		})
		const set = new Set(members)
		const path = members.length > 0 ? model.pathTo(members[0]) : null
		if (!path) {
			return null
		}
		// From the deepest row out: a row holds more parts the further out it is
		let found = null
		for (let i = path.length - 1; i >= 0; i--) {
			// Counted with the row: a row around the set is not walked to be turned down
			if (path[i].parts > set.size) {
				break
			}
			const inside = model.renderablesOf(path[i])
			if (inside.length === set.size && inside.every((node) => set.has(node))) {
				found = path[i]
			}
		}
		return found
	}).filter(Boolean)
}
