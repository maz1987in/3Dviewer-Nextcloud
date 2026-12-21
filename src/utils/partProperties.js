/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What the Parts panel shows about a chosen part of a model that is not IFC: a few facts
 * and groups of properties, as text, from what the file says about it.
 *
 * - glTF/GLB: a node's `extras` and its mesh's, as `loaders/gltfExtras.js` kept them.
 * - Rhino 3DM: the object's type, layer, hyperlink and user text, from the `userData`
 *   three.js's Rhino3dmLoader fills.
 * - dotbim: the element's type, GUID and `info`, from the `userData` our loader fills.
 * - FreeCAD: the object's type, description and properties, as `loaders/types/fcstd.js`
 *   kept them.
 * - STEP: the product's id, description, revision and attributes, measures with their
 *   units, as `loaders/stepProducts.js` kept them.
 *
 * Read when a part is chosen, so it is in the Parts chunk. Plain module, no Vue, no DOM.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { fileProperties } from './fileProperties.js'

/** The most properties a part shows, as for an IFC element. */
const MAX_PROPERTIES = 200

/** The longest a value is shown; past it, it is cut and ends in an ellipsis. */
const MAX_VALUE_LENGTH = 500

/**
 * @param {string} text - A value
 * @return {string} It, cut to MAX_VALUE_LENGTH
 */
function cut(text) {
	return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text
}

/**
 * @param {number} value - A number
 * @return {string} A whole number as it is, since it may be an ID or a part number;
 *   any other to six significant figures, as IFC values are shown
 */
function formatNumber(value) {
	if (Number.isSafeInteger(value) || !Number.isFinite(value)) {
		return String(value)
	}
	return String(Number(value.toPrecision(6)))
}

/**
 * @param {unknown} value - A string, number or boolean
 * @return {string} It as text; an empty string for anything else
 */
function formatScalar(value) {
	if (typeof value === 'boolean') {
		return value ? t('threedviewer', 'Yes') : t('threedviewer', 'No')
	}
	if (typeof value === 'number') {
		return formatNumber(value)
	}
	return typeof value === 'string' ? value.trim() : ''
}

/**
 * @param {unknown} value - A value from a JSON document
 * @return {boolean} Whether it is a string, number or boolean
 */
const isScalar = (value) => ['string', 'number', 'boolean'].includes(typeof value)

/**
 * A value from a JSON document as text: a plain value as it is, a list of plain values
 * joined with commas, anything else as compact JSON.
 *
 * @param {unknown} value - The value
 * @return {string} It as text, cut; an empty string for nothing
 */
function formatJsonValue(value) {
	if (value === null || value === undefined) {
		return ''
	}
	if (isScalar(value)) {
		return cut(formatScalar(value))
	}
	if (Array.isArray(value) && value.every(isScalar)) {
		return cut(value.map(formatScalar).filter((text) => text !== '').join(', '))
	}
	if (typeof value === 'object' && Object.keys(value).length === 0) {
		return ''
	}
	try {
		return cut(JSON.stringify(value) ?? '')
	} catch {
		return ''
	}
}

/**
 * @param {Array<[string, unknown]>} entries - Names and values
 * @param {(value: unknown) => string} format - How a value is written
 * @return {{name: string, value: string}[]} The ones with a name and a value
 */
function rows(entries, format) {
	const found = []
	for (const [name, value] of entries) {
		const text = format(value)
		if (typeof name === 'string' && name.trim() !== '' && text !== '') {
			found.push({ name, value: text })
		}
	}
	return found
}

/**
 * @param {object} extras - A glTF `extras` object
 * @param {string} name - What to call its plain values
 * @return {{name: string, properties: object[]}[]} Its plain values under `name`, then each
 *   value that is an object as a group of its own
 */
function extrasSets(extras, name) {
	const plain = []
	const nested = []
	for (const [key, value] of Object.entries(extras)) {
		if (value && typeof value === 'object' && !Array.isArray(value)) {
			nested.push({ name: key, properties: rows(Object.entries(value), formatJsonValue) })
		} else {
			plain.push([key, value])
		}
	}
	return [{ name, properties: rows(plain, formatJsonValue) }, ...nested]
}

/**
 * @param {object} data - What `recordGltfExtras` kept
 * @return {{facts: object[], sets: object[]}} The part's
 */
function describeGltf(data) {
	return {
		facts: [],
		sets: [
			...(data.node ? extrasSets(data.node, t('threedviewer', 'Custom properties')) : []),
			...(data.mesh ? extrasSets(data.mesh, t('threedviewer', 'Mesh custom properties')) : []),
		],
	}
}

/**
 * @param {number[]} numbers - Coordinates
 * @return {string} They, as "x, y, z"
 */
const formatTriple = (numbers) => numbers.map(formatNumber).join(', ')

/**
 * @param {object} value - A FreeCAD value as the loader kept it
 * @return {string} It as text, cut; an empty string for nothing
 */
function formatFreecadValue(value) {
	if (!value || typeof value !== 'object') {
		return ''
	}
	const withUnit = (text) => (value.unit ? `${text} ${value.unit}` : text)
	if (typeof value.text === 'string') {
		return cut(value.text.trim())
	}
	if (typeof value.number === 'number') {
		return withUnit(formatNumber(value.number))
	}
	if (typeof value.bool === 'boolean') {
		return formatScalar(value.bool)
	}
	if (Array.isArray(value.list)) {
		return cut(value.list.filter((item) => item !== '').join(', '))
	}
	if (Array.isArray(value.vector)) {
		return withUnit(formatTriple(value.vector))
	}
	if (value.placement) {
		const { position, angle, axis } = value.placement
		const at = t('threedviewer', '{position} mm', { position: formatTriple(position) })
		const degrees = (angle * 180) / Math.PI
		if (!Number.isFinite(degrees) || Math.abs(degrees) < 1e-9) {
			return at
		}
		return t('threedviewer', '{position}, turned {angle}° about {axis}', { position: at, angle: formatNumber(degrees), axis: formatTriple(axis) })
	}
	return ''
}

/**
 * @param {object} data - What the FreeCAD loader kept
 * @return {{facts: object[], sets: object[]}} The part's
 */
function describeFreecad(data) {
	const facts = rows([
		[t('threedviewer', 'Type'), data.type],
		[t('threedviewer', 'Description'), data.description],
	], formatScalar)
	const sets = (data.groups ?? []).map((group) => ({
		name: group.name ?? t('threedviewer', 'Properties'),
		properties: rows(group.properties.map((property) => [property.name, property.value]), formatFreecadValue),
	}))
	return { facts, sets }
}

/** Units written right after their number, with no space: 30°, 5′ */
const UNSPACED_UNITS = new Set(['°', '′', '″'])

/**
 * @param {unknown} value - A STEP attribute's value: a string, number or boolean, or a
 *   measure's number and unit
 * @return {string} It as text: a measure as "2.5 kg", or "30°"
 */
function formatStepValue(value) {
	if (value && typeof value === 'object' && typeof value.number === 'number' && typeof value.unit === 'string') {
		const number = formatNumber(value.number)
		return UNSPACED_UNITS.has(value.unit) ? `${number}${value.unit}` : `${number} ${value.unit}`
	}
	return formatScalar(value)
}

/**
 * @param {object} data - What `loaders/stepProducts.js` kept of a product
 * @return {{facts: object[], sets: object[]}} Its
 */
function describeStep(data) {
	const facts = rows([
		[t('threedviewer', 'Part number'), data.id],
		[t('threedviewer', 'Description'), data.description],
		[t('threedviewer', 'Revision'), data.revision],
	], formatScalar)
	const sets = (data.groups ?? []).map((group) => ({
		name: group.name || t('threedviewer', 'Properties'),
		properties: rows(group.properties.map((property) => [property.name, property.value]), formatStepValue),
	}))
	return { facts, sets }
}

/**
 * @param {THREE.Object3D} node - A node of a Rhino model
 * @return {?object} The `userData` of the file's root, with its layer table
 */
function rhinoFileOf(node) {
	for (let current = node.parent; current; current = current.parent) {
		if (current.userData?.objectType === 'File3dm') {
			return current.userData
		}
	}
	return null
}

/**
 * @param {unknown} pairs - Rhino user text, as `[key, value]` pairs
 * @return {{name: string, value: string}[]} The rows
 */
const userText = (pairs) => rows(Array.isArray(pairs) ? pairs.filter(Array.isArray) : [], formatScalar)

/**
 * @param {THREE.Object3D} node - An object of a Rhino model
 * @return {{facts: object[], sets: object[]}} Its
 */
function describeRhino(node) {
	const { attributes, objectType } = node.userData
	const layers = rhinoFileOf(node)?.layers
	const layer = Array.isArray(layers) && Number.isInteger(attributes.layerIndex) ? layers[attributes.layerIndex] : null
	const facts = rows([
		[t('threedviewer', 'Type'), objectType],
		[t('threedviewer', 'Layer'), layer ? (layer.fullPath || layer.name) : ''],
		[t('threedviewer', 'Hyperlink'), attributes.url],
	], formatScalar)
	return {
		facts,
		sets: [
			{ name: t('threedviewer', 'User text'), properties: userText(attributes.userStrings) },
			{ name: t('threedviewer', 'Geometry user text'), properties: userText(attributes.geometry?.userStrings) },
		],
	}
}

/**
 * @param {object} dotbim - A dotbim element's `userData.dotbim`
 * @return {{facts: object[], sets: object[]}} Its
 */
function describeDotbim(dotbim) {
	const facts = rows([[t('threedviewer', 'Type'), dotbim.type]], formatScalar)
	if (typeof dotbim.guid === 'string' && dotbim.guid.trim() !== '') {
		facts.push({ name: t('threedviewer', 'GUID'), value: dotbim.guid.trim(), mono: true })
	}
	const info = dotbim.info && typeof dotbim.info === 'object' ? Object.entries(dotbim.info) : []
	return { facts, sets: [{ name: t('threedviewer', 'Info'), properties: rows(info, formatJsonValue) }] }
}

/**
 * @param {THREE.Object3D} node - A node
 * @return {?{facts: object[], sets: object[]}} What its file says about it, or null
 */
function describeNode(node) {
	const kept = fileProperties(node)
	if (kept?.kind === 'gltf') {
		return describeGltf(kept)
	}
	if (kept?.kind === 'freecad') {
		return describeFreecad(kept)
	}
	if (kept?.kind === 'step') {
		return describeStep(kept)
	}
	const userData = node.userData ?? {}
	if (userData.attributes && typeof userData.attributes === 'object' && typeof userData.objectType === 'string' && userData.objectType !== 'File3dm') {
		return describeRhino(node)
	}
	if (userData.dotbim && typeof userData.dotbim === 'object') {
		return describeDotbim(userData.dotbim)
	}
	return null
}

/**
 * What the file says about a row of the Parts list: that of the innermost node of the
 * row's chain that has anything, as for an IFC element. A Rhino block is the exception: a
 * block of one object is one row, and is described by its instance, as Rhino describes it.
 *
 * @param {{chain: THREE.Object3D[]}} record - A row
 * @return {?{facts: {name: string, value: string, mono?: boolean}[], sets: {name: string, properties: {name: string, value: string}[]}[]}}
 *   Facts and groups with something in them, at most MAX_PROPERTIES properties in all;
 *   null when the file says nothing about it
 */
export function partPropertiesOf(record) {
	const block = record.chain.find((node) => node.userData?.objectType === 'InstanceReference')
	const order = block ? [block] : [...record.chain].reverse()
	for (const node of order) {
		const described = describeNode(node)
		if (!described) {
			continue
		}
		let room = MAX_PROPERTIES
		const sets = []
		for (const set of described.sets) {
			const properties = set.properties.slice(0, room)
			room -= properties.length
			if (properties.length > 0) {
				sets.push({ name: set.name, properties })
			}
		}
		if (described.facts.length > 0 || sets.length > 0) {
			return { facts: described.facts, sets }
		}
	}
	return null
}
