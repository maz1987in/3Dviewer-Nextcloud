/**
 * A view of a model, carried in a link: `?view=1.<base64url JSON>`.
 *
 * The leading number is the format's version, so a link made today still opens after the
 * format changes. The JSON uses one-letter keys and rounded numbers to keep links short
 * enough for chat and email.
 *
 * Whatever arrives in a link was typed or edited by someone, so `decodeView` trusts none
 * of it: every value is checked against what the viewer accepts and clamped to its range.
 * A camera that fails the check rejects the whole view; any other field that fails is
 * dropped and the rest still applies.
 *
 * The camera is held relative to the model, not to a viewer's scene: the full viewer
 * moves a model to the middle of its scene and the light viewer leaves it where the file
 * puts it, so a position in either scene would aim the other at the wrong place.
 *
 * The older `cam=` links, which carried the camera alone, are still read
 * (`cameraUrlState.js`). Those were in the full viewer's scene, and say so (`inScene`).
 *
 * An OpenSCAD design's settings travel as `d`, those that differ from the file by name;
 * whether the design still offers them is openscad/parameters.js `linkedValues`. Text in
 * them is any language, so the JSON is written as UTF-8 before base64.
 *
 * Which parts are drawn travels as `p`, runs along the parts' numbers in the file's order;
 * numbering them, and hiding what a link hides, is utils/partsInView.js.
 *
 * A link that names a note and nothing else, `?note=<id>`, is read too: it is what the
 * server writes into a notification, and the server has no camera to put in it. Such a
 * view has no `camera`, so the viewer frames the model as it usually does and focuses the
 * note.
 */

import { Vector3 } from 'three'
import { generateUrl } from '@nextcloud/router'
import { parseCameraState, CAMERA_URL_PARAM } from './cameraUrlState.js'
import { LIGHTING_PRESETS } from '../config/lightingPresets.js'
import { RENDER_MODES } from '../composables/useRenderMode.js'
import { COLOUR_BY } from '../pointclouds/colourModes.js'
import { POINT_SIZE } from '../pointclouds/limits.js'

export const VIEW_PARAM = 'view'
/** A link to a note alone (`?note=<id>`), as the server writes one into a notification */
export const NOTE_PARAM = 'note'
export const VIEW_VERSION = 1

/** Coordinates past this are not a camera anyone placed by orbiting a model. */
const MAX_COORDINATE = 1e7
const ZOOM_RANGE = [0.01, 100]
/** More parts than this is not a model anyone made, but an edited link. */
const MAX_PARTS = 10_000_000
/** More variants than this is not a model anyone made, but an edited link. */
const MAX_VARIANTS = 10_000
/** More rows chosen than this is not a link anyone would send. */
const MAX_CHOSEN_ROWS = 1000
/** More runs of shown and hidden parts than this is not a link anyone could send. */
const MAX_RUNS = 100_000
/** More settings than this is not a design anyone wrote, but an edited link. */
const MAX_SETTINGS = 500
/** A setting's name: as OpenSCAD's own (openscad/parameters.js), and no longer than this */
const SETTING_NAME = /^[$\w]{1,200}$/
/** A text longer than this is not one anyone typed into a setting. */
const MAX_TEXT = 2000
/** Numbers in a vector setting */
const MAX_VECTOR = 64
const AXES = ['x', 'y', 'z']
const BOX_FACES = ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax']

const round = (n, places) => Number(Number(n).toFixed(places))
const clamp = (n, [lo, hi]) => Math.min(hi, Math.max(lo, n))
const isNumber = (n) => typeof n === 'number' && Number.isFinite(n)
const isVector = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => isNumber(n) && Math.abs(n) <= MAX_COORDINATE)

/**
 * @typedef {object} ViewState
 * @property {{position: number[], target: number[], zoom: number, projection: ('perspective'|'orthographic')}} [camera] - missing from a link that only names a note
 * @property {string} [renderMode] - one of RENDER_MODES
 * @property {boolean} [wireframe]
 * @property {boolean} [edges] - whether the model's edges are drawn; missing from an older link,
 *   which leaves it to the reader's own choice
 * @property {string} [lighting] - a key of LIGHTING_PRESETS
 * @property {number} [variant] - the number of the model's variant showing (utils/materialVariants.js);
 *   left out for the file's own look
 * @property {{mode: 'plane', axis: string, position: number, flipped: boolean}|{mode: 'box', offsets: object}} [clipping]
 * @property {number} [exploded] - 0..1
 * @property {number} [note] - a shared note's id
 * @property {number} [pointSize] - a scan's point size, in px (POINT_SIZE)
 * @property {string} [colourBy] - what a scan is coloured by, one of COLOUR_BY
 * @property {{count: number, runs: number[]}} [parts] - which of the model's parts are
 *   drawn: how many it has, and runs along their numbers, drawn first (utils/partsInView.js)
 * @property {{count: number, rows: number[][]}} [chosen] - the rows chosen in Parts: how many
 *   parts the model has, and each row's parts as runs along their numbers, those in it first
 *   (utils/partsInView.js `captureChosen`)
 * @property {LinkedComparison} [comparison] - what the model is compared with
 * @property {Object<string, (number|string|boolean|number[])>} [design] - an OpenSCAD design's
 *   settings that differ from the file, by name
 */

/**
 * @typedef {object} LinkedComparison
 * @property {'version'|'file'} source - an earlier version of the file, or another file
 * @property {string|number} id - the version's id (its timestamp, as text) or the file's id
 * @property {boolean} overlay - whether the compared model is over the open one
 * @property {boolean} changes - whether Changes is shown
 * @property {?number} toleranceMm - the smallest change coloured; null for the automatic size
 * @property {?number} farMm - for a scan against a mesh, points further than this are left out
 */

/**
 * @param {string} text - Any text
 * @return {string} It as UTF-8, in base64url without padding; ASCII, as a link held before
 *   designs, comes out as it always did
 */
function toBase64Url(text) {
	const bytes = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
	return btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * @param {string} value - base64url, with or without padding
 * @return {string} The text it holds
 * @throws {Error} If it is not base64, or not UTF-8
 */
function fromBase64Url(value) {
	const bytes = atob(value.replace(/-/g, '+').replace(/_/g, '/'))
	return decodeURIComponent(Array.from(bytes, (byte) => `%${byte.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''))
}

/**
 * Write a view as the value of the `view` parameter.
 *
 * @param {ViewState} view
 * @return {string}
 */
export function encodeView(view) {
	const { camera } = view
	const out = {
		c: {
			p: camera.position.map((n) => round(n, 4)),
			t: camera.target.map((n) => round(n, 4)),
			z: round(camera.zoom, 4),
			o: camera.projection === 'orthographic' ? 1 : 0,
		},
	}
	if (view.renderMode !== undefined) out.r = view.renderMode
	if (view.wireframe !== undefined) out.w = view.wireframe ? 1 : 0
	if (view.edges !== undefined) {
		out.b = view.edges ? 1 : 0
	}
	if (view.lighting !== undefined) out.l = view.lighting
	if (view.variant !== undefined) out.m = view.variant
	if (view.clipping) {
		out.k = view.clipping.mode === 'box'
			? { m: 'b', o: BOX_FACES.map((face) => round(view.clipping.offsets?.[face], 3)) }
			: { m: 'p', a: view.clipping.axis, s: round(view.clipping.position, 3), f: view.clipping.flipped ? 1 : 0 }
	}
	if (view.exploded !== undefined) out.e = round(view.exploded, 3)
	if (view.note !== undefined) out.n = view.note
	if (view.pointSize !== undefined) out.ps = Math.round(view.pointSize / POINT_SIZE.step) * POINT_SIZE.step
	if (view.colourBy !== undefined) out.cb = view.colourBy
	if (view.parts) out.p = [view.parts.count, ...view.parts.runs]
	if (view.chosen) {
		out.s = [view.chosen.count, ...view.chosen.rows.flatMap((runs) => [runs.length, ...runs])]
	}
	if (view.comparison) {
		out.v = encodeComparison(view.comparison)
	}
	if (view.design) {
		out.d = view.design
	}
	return `${VIEW_VERSION}.${toBase64Url(JSON.stringify(out))}`
}

/**
 * What a view is compared with, as `v` holds it: only what is set travels.
 *
 * @param {LinkedComparison} comparison - the comparison
 * @return {object} `{ s, i }`, with `o`, `x`, `t` and `d` when set
 */
function encodeComparison({ source, id, overlay, changes, toleranceMm, farMm }) {
	const v = { s: source === 'version' ? 'v' : 'f', i: id }
	if (overlay) {
		v.o = 1
	}
	if (changes) {
		v.x = 1
	}
	if (toleranceMm) {
		v.t = toleranceMm
	}
	if (farMm) {
		v.d = farMm
	}
	return v
}

/**
 * @param {unknown} size - a size from a link
 * @return {?number} it, when a positive, finite length; else null
 */
const linkedSize = (size) => (isNumber(size) && size > 0 ? size : null)

/**
 * What a link says the view is compared with: an earlier version by its id (its timestamp,
 * digits) or another file by its id.
 *
 * @param {unknown} v - the compact comparison
 * @return {LinkedComparison|undefined} it, or undefined when it doesn't check out
 */
function decodeComparison(v) {
	if (!v || typeof v !== 'object' || Array.isArray(v)) {
		return undefined
	}
	const version = v.s === 'v' && typeof v.i === 'string' && /^[0-9]{1,20}$/.test(v.i)
	const file = v.s === 'f' && Number.isSafeInteger(v.i) && v.i > 0
	if (!version && !file) {
		return undefined
	}
	return {
		source: version ? 'version' : 'file',
		id: v.i,
		overlay: v.o === 1,
		changes: v.x === 1,
		toleranceMm: linkedSize(v.t),
		farMm: linkedSize(v.d),
	}
}

/**
 * @param {*} k - the compact cut
 * @return {object|undefined} the cut, or undefined when it doesn't check out
 */
function decodeClipping(k) {
	if (!k || typeof k !== 'object') return undefined
	if (k.m === 'p') {
		if (!AXES.includes(k.a) || !isNumber(k.s)) return undefined
		return { mode: 'plane', axis: k.a, position: clamp(k.s, [-1, 1]), flipped: k.f === 1 }
	}
	if (k.m === 'b') {
		if (!Array.isArray(k.o) || k.o.length !== BOX_FACES.length || !k.o.every(isNumber)) return undefined
		return { mode: 'box', offsets: Object.fromEntries(BOX_FACES.map((face, i) => [face, clamp(k.o[i], [0, 1])])) }
	}
	return undefined
}

/**
 * @param {unknown} value - a setting's value from a link
 * @return {boolean} whether it is one a setting can hold
 */
const isSettingValue = (value) => (isNumber(value) || typeof value === 'boolean'
	|| (typeof value === 'string' && value.length <= MAX_TEXT)
	|| (Array.isArray(value) && value.length >= 1 && value.length <= MAX_VECTOR && value.every(isNumber)))

/**
 * @param {unknown} d - a design's settings, by name
 * @return {object|undefined} those that are settings at all, or undefined when none are;
 *   whether the design offers them is for the design to say
 */
function decodeDesign(d) {
	if (!d || typeof d !== 'object' || Array.isArray(d)) {
		return undefined
	}
	const settings = Object.entries(d)
	if (settings.length > MAX_SETTINGS) {
		return undefined
	}
	const kept = settings.filter(([name, value]) => SETTING_NAME.test(name) && isSettingValue(value))
	return kept.length > 0 ? Object.fromEntries(kept) : undefined
}

/**
 * @param {*} p - the compact parts: the count, then the runs
 * @return {object|undefined} the parts, or undefined when they don't check out or hide nothing
 */
function decodeParts(p) {
	if (!Array.isArray(p) || p.length < 2 || p.length > MAX_RUNS + 1) return undefined
	if (!p.every((n) => Number.isSafeInteger(n) && n >= 0)) return undefined
	const [count, ...runs] = p
	if (count < 1 || count > MAX_PARTS) return undefined
	if (runs.reduce((sum, run) => sum + run, 0) !== count) return undefined
	// A view that hides nothing says nothing about parts
	if (!runs.some((run, i) => i % 2 === 1 && run > 0)) return undefined
	return { count, runs }
}

/**
 * @param {unknown} s - the compact rows chosen: the count, then each row's number of runs and runs
 * @return {object|undefined} the rows chosen, or undefined when they don't check out
 */
function decodeChosen(s) {
	if (!Array.isArray(s) || s.length < 3 || s.length > MAX_RUNS + 1 || !s.every((n) => Number.isSafeInteger(n) && n >= 0)) {
		return undefined
	}
	const count = s[0]
	if (count < 1 || count > MAX_PARTS) {
		return undefined
	}
	const rows = []
	for (let at = 1; at < s.length;) {
		const length = s[at]
		const runs = s.slice(at + 1, at + 1 + length)
		// Each row: its runs all there, within the parts, and at least one part in it
		const fits = length >= 1 && runs.length === length && rows.length < MAX_CHOSEN_ROWS
			&& runs.reduce((sum, run) => sum + run, 0) <= count && runs.some((run, i) => i % 2 === 0 && run > 0)
		if (!fits) {
			return undefined
		}
		rows.push(runs)
		at += 1 + length
	}
	return { count, rows }
}

/**
 * Read a `view` parameter's value. Null for anything that isn't a view this version wrote.
 *
 * @param {*} raw
 * @return {ViewState|null}
 */
export function decodeView(raw) {
	if (typeof raw !== 'string') return null
	const dot = raw.indexOf('.')
	if (dot < 1 || raw.slice(0, dot) !== String(VIEW_VERSION)) return null

	let data
	try {
		data = JSON.parse(fromBase64Url(raw.slice(dot + 1)))
	} catch {
		return null
	}
	if (!data || typeof data !== 'object' || Array.isArray(data)) return null

	const c = data.c
	if (!c || typeof c !== 'object' || !isVector(c.p) || !isVector(c.t) || !isNumber(c.z)) return null
	const view = {
		camera: {
			position: c.p,
			target: c.t,
			zoom: clamp(c.z, ZOOM_RANGE),
			projection: c.o === 1 ? 'orthographic' : 'perspective',
		},
	}

	if (RENDER_MODES.includes(data.r)) view.renderMode = data.r
	if (data.w === 0 || data.w === 1) view.wireframe = data.w === 1
	if (data.b === 0 || data.b === 1) {
		view.edges = data.b === 1
	}
	if (typeof data.l === 'string' && Object.prototype.hasOwnProperty.call(LIGHTING_PRESETS, data.l)) view.lighting = data.l
	if (Number.isInteger(data.m) && data.m >= 0 && data.m < MAX_VARIANTS) view.variant = data.m
	const clipping = decodeClipping(data.k)
	if (clipping) view.clipping = clipping
	if (isNumber(data.e)) view.exploded = clamp(data.e, [0, 1])
	if (Number.isSafeInteger(data.n) && data.n > 0) view.note = data.n
	if (isNumber(data.ps)) view.pointSize = clamp(data.ps, [POINT_SIZE.min, POINT_SIZE.max])
	if (COLOUR_BY.includes(data.cb)) view.colourBy = data.cb
	const parts = decodeParts(data.p)
	if (parts) view.parts = parts
	const chosen = decodeChosen(data.s)
	if (chosen) {
		view.chosen = chosen
	}
	const comparison = decodeComparison(data.v)
	if (comparison) {
		view.comparison = comparison
	}
	const design = decodeDesign(data.d)
	if (design) {
		view.design = design
	}
	return view
}

/**
 * The view the page's URL carries: `view`, or else the older camera-only `cam`, or else
 * a bare `note`.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @return {ViewState|null}
 */
export function readViewFromUrl(search = (typeof window !== 'undefined' ? window.location.search : '')) {
	const params = new URLSearchParams(search)
	if (params.has(VIEW_PARAM)) {
		const view = decodeView(params.get(VIEW_PARAM))
		if (view) return view
	}
	const legacy = parseCameraState(params.get(CAMERA_URL_PARAM) ?? '')
	if (!legacy) {
		// Digits only: Number() would also take '1e3', '0x10' and ' 7 ' for an id
		const noteId = /^[0-9]{1,15}$/.test(params.get(NOTE_PARAM) ?? '') ? Number(params.get(NOTE_PARAM)) : 0
		return noteId > 0 ? { note: noteId } : null
	}
	const { position: p, target: t } = legacy
	return {
		camera: {
			position: [p.x, p.y, p.z],
			target: [t.x, t.y, t.z],
			zoom: clamp(legacy.zoom, ZOOM_RANGE),
			projection: 'perspective',
		},
		inScene: true,
	}
}

// A page shows one model from a link; whichever viewer asks first takes it
let viewTaken = false

/**
 * The page's view link, handed out once. A viewer opening its next model, or a second
 * viewer on the same page, gets null and frames as usual, though the link stays in the
 * address bar.
 *
 * @param {string} [search] - a query string; the page's own by default
 * @return {ViewState|null}
 */
export function takeViewFromUrl(search) {
	if (viewTaken) return null
	viewTaken = true
	return readViewFromUrl(search)
}

/**
 * The camera as a link holds it: relative to the model.
 *
 * @param {object} camera - THREE camera
 * @param {object} controls - OrbitControls (needs `.target`)
 * @param {object} [model] - the model's root object; without it, the scene is the frame
 * @return {object} a ViewState's camera
 */
export function cameraFromScene(camera, controls, model) {
	const position = camera.position.clone()
	const target = controls.target.clone()
	if (model) {
		model.updateWorldMatrix(true, false)
		model.worldToLocal(position)
		model.worldToLocal(target)
	}
	return {
		position: position.toArray(),
		target: target.toArray(),
		zoom: typeof camera.zoom === 'number' ? camera.zoom : 1,
		projection: camera.isOrthographicCamera ? 'orthographic' : 'perspective',
	}
}

/**
 * A linked camera, put into the scene of a viewer that placed the model as `model` is.
 *
 * @param {object} linked - a ViewState's camera
 * @param {object} model - the model's root object
 * @return {{position: number[], target: number[]}}
 */
export function cameraToScene(linked, model) {
	model.updateWorldMatrix(true, false)
	return {
		position: model.localToWorld(new Vector3(...linked.position)).toArray(),
		target: model.localToWorld(new Vector3(...linked.target)).toArray(),
	}
}

/**
 * Whether a linked camera's target is still somewhere near the model: inside its box,
 * grown by the box's own size on every side. A link made for a file that has since
 * changed can aim at empty space, and then the usual framing serves better.
 *
 * @param {number[]} target - [x, y, z]
 * @param {object} box - THREE.Box3 of the model as placed
 * @return {boolean} true when there is no box to judge by
 */
export function isUsableTarget(target, box) {
	if (!box || box.isEmpty()) return true
	const size = box.getSize(box.min.clone())
	const grown = box.clone().expandByVector(size)
	const [x, y, z] = target
	return x >= grown.min.x && x <= grown.max.x && y >= grown.min.y && y <= grown.max.y
		&& z >= grown.min.z && z <= grown.max.z
}

/**
 * Whether a linked camera still frames the model: its target near the model, and the
 * camera within a hundredth and a hundred times the model's size of it. A model scaled
 * since the link was made can put a camera inside it or out where it is a speck.
 *
 * @param {number[]} position - [x, y, z], in the viewer's scene
 * @param {number[]} target - [x, y, z], in the viewer's scene
 * @param {object} box - THREE.Box3 of the model as placed
 * @return {boolean}
 */
export function isUsableCamera(position, target, box) {
	if (!isUsableTarget(target, box)) return false
	if (!box || box.isEmpty()) return true
	const size = box.getSize(box.min.clone())
	const extent = Math.max(size.x, size.y, size.z)
	const distance = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2])
	return extent <= 0 || (distance >= extent / 100 && distance <= extent * 100)
}

/**
 * The view the full viewer is showing. The cut and the exploded view are included only
 * while they are on, so a link never switches on a tool its sender had off.
 *
 * @param {object} state - plain values, read from the viewer's composables
 * @param {object|null} state.camera - THREE camera
 * @param {object|null} state.controls - OrbitControls (needs `.target`)
 * @param {object} [state.model] - the model's root object, which the camera is held relative to
 * @param {string} state.renderMode
 * @param {boolean} state.wireframe
 * @param {boolean} [state.edges] - whether the model's edges are drawn
 * @param {string} state.lightingPreset
 * @param {?number} [state.variant] - the number of the model's variant showing; null for the file's own look
 * @param {{isActive: boolean, mode: string, axis: string, position: number, flipped: boolean, boxOffsets: object}} state.clipping
 * @param {{isActive: boolean, factor: number}} state.exploded
 * @param {number|null} state.highlightedNoteId
 * @param {?{pointSize: number, colourBy: string}} [state.pointCloud] - a scan's, when the model is one
 * @param {?{count: number, runs: number[]}} [state.parts] - which parts are drawn, while
 *   some are hidden (utils/partsInView.js)
 * @param {?{count: number, rows: number[][]}} [state.chosen] - the rows chosen in Parts
 * @param {?LinkedComparison} [state.comparison] - what the model is compared with
 * @param {?object} [state.design] - an OpenSCAD design's settings that differ from the file
 * @return {ViewState|null} null without a camera
 */
export function captureViewState({ camera, controls, model, renderMode, wireframe, edges, lightingPreset, variant = null, clipping, exploded, highlightedNoteId, pointCloud = null, parts = null, chosen = null, comparison = null, design = null }) {
	if (!camera?.position || !controls?.target) return null
	const view = {
		camera: cameraFromScene(camera, controls, model),
		renderMode,
		wireframe: !!wireframe,
		lighting: lightingPreset,
	}
	if (edges !== undefined) {
		view.edges = edges
	}
	if (variant !== null) view.variant = variant
	const cut = cutInView(clipping)
	if (cut) {
		view.clipping = cut
	}
	if (exploded?.isActive) view.exploded = exploded.factor
	if (highlightedNoteId) view.note = highlightedNoteId
	if (pointCloud) {
		view.pointSize = pointCloud.pointSize
		view.colourBy = pointCloud.colourBy
	}
	if (parts) view.parts = parts
	if (chosen) {
		view.chosen = chosen
	}
	if (comparison) {
		view.comparison = comparison
	}
	if (design) {
		view.design = design
	}
	return view
}

/**
 * The cross-section as a view holds it.
 *
 * @param {?{isActive: boolean, mode: string, axis: string, position: number, flipped: boolean, boxOffsets: object}} clipping -
 *   its state, as plain values
 * @return {?object} null while nothing is cut
 */
export function cutInView(clipping) {
	if (!clipping?.isActive) {
		return null
	}
	return clipping.mode === 'box'
		? { mode: 'box', offsets: { ...clipping.boxOffsets } }
		: { mode: 'plane', axis: clipping.axis, position: clipping.position, flipped: !!clipping.flipped }
}

/**
 * What of a view a public page shows: it has the light viewer, without the tools the rest
 * of a view is about.
 *
 * @param {ViewState} view
 * @return {ViewState} its camera, its edges, its variant, its cut, its hidden parts and a design's
 *   settings, which a public page has a Customize panel for
 */
export function publicView({ camera, edges, variant, clipping, parts, design }) {
	return { camera, ...(clipping ? { clipping } : {}), ...(edges !== undefined ? { edges } : {}), ...(variant !== undefined ? { variant } : {}), ...(parts ? { parts } : {}), ...(design ? { design } : {}) }
}

/**
 * Where a link copied from the light viewer points. A public-link visitor gets the page
 * they are on, the share link; a logged-in user in Files gets the file in the full
 * viewer, which opens it with everything a view link carries.
 *
 * @param {object} where
 * @param {boolean} where.isPublic - on a public share page
 * @param {string} where.pageUrl - the page's own address
 * @param {string} where.origin - the instance's origin
 * @param {number|string} where.fileId
 * @return {string}
 */
export function viewerLinkBase({ isPublic, pageUrl, origin, fileId }) {
	return isPublic ? pageUrl : origin + generateUrl('/apps/threedviewer/f/{fileId}', { fileId })
}

/**
 * A link to `base` showing `view`. Every other parameter of `base` is kept; an older
 * `cam` is dropped, since `view` replaces it.
 *
 * @param {string} base - an absolute URL
 * @param {ViewState} view
 * @return {string}
 */
export function buildViewUrl(base, view) {
	const url = new URL(base)
	url.searchParams.delete(CAMERA_URL_PARAM)
	url.searchParams.set(VIEW_PARAM, encodeView(view))
	return url.toString()
}
