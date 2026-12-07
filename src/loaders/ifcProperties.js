/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * What an IFC file says about its elements, read when the Parts panel asks.
 *
 * The loader reads geometry and nothing else, so opening a model costs what it always did.
 * This opens the file again, once, when the Parts panel is first shown for it, and reads
 * what the tree needs to name and group the elements (`describe`: name, type and storey),
 * then, only for an element that is chosen, its material, property sets and quantities
 * (`read`), or, once something is typed in the filter, every element's at once (`index`).
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'
import { IFCRELASSOCIATESMATERIAL, IFCRELCONTAINEDINSPATIALSTRUCTURE, IFCRELDEFINESBYPROPERTIES, IFCRELDEFINESBYTYPE, IFCUNITASSIGNMENT } from 'web-ifc'
import { createIfcApi, ifcTypeLabel } from './ifcRuntime.js'
import { searchable } from '../utils/partSearch.js'

/** A model with more property sets or properties than this is read to here only. */
const MAX_SETS = 40
const MAX_PROPERTIES = 200

/** The fields of an IFC property or quantity that hold its value, in the order to look. */
const VALUE_FIELDS = ['NominalValue', 'LengthValue', 'AreaValue', 'VolumeValue', 'CountValue', 'WeightValue', 'TimeValue', 'EnumerationValues', 'ListValues']

/** How long the filter's reading of a file runs, in milliseconds, before the browser gets a turn. */
const INDEX_SLICE_MS = 12

/** The attributes of an element worth listing beside its property sets. */
const ATTRIBUTES = ['Description', 'ObjectType', 'Tag', 'PredefinedType']

/** A length unit's symbol, by its SI prefix, or by the name of a unit converted from one. */
const LENGTH_PREFIXES = { MILLI: 'mm', CENTI: 'cm', DECI: 'dm', KILO: 'km' }
const CONVERTED_LENGTHS = { foot: 'ft', feet: 'ft', inch: 'in', yard: 'yd', mile: 'mi' }

/** How many materials or layers of one element are listed at most. */
const MAX_MATERIAL_ROWS = 50

/**
 * The references in a field that holds one or a list, as line IDs.
 *
 * @param {object|Array|null} [field] - `{value}` or a list of them
 * @return {number[]} The IDs
 */
function refs(field) {
	return (Array.isArray(field) ? field : field ? [field] : [])
		.map((ref) => ref?.value)
		.filter(Number.isFinite)
}

/**
 * What web-ifc wraps a value in, as text.
 *
 * @param {object|Array|string|number|boolean|null} [wrapped] - A `{value}` object, an array of
 *   them, or a plain value
 * @return {string} The value in words; an empty string for none
 */
export function formatValue(wrapped) {
	if (wrapped === null || wrapped === undefined) {
		return ''
	}
	if (Array.isArray(wrapped)) {
		return wrapped.map(formatValue).filter((part) => part !== '').join(', ')
	}
	const value = typeof wrapped === 'object' && 'value' in wrapped ? wrapped.value : wrapped
	if (typeof value === 'boolean') {
		return value ? t('threedviewer', 'Yes') : t('threedviewer', 'No')
	}
	if (typeof value === 'number') {
		return String(Number(value.toPrecision(6)))
	}
	return typeof value === 'string' ? value : ''
}

/**
 * @param {object} line - An IfcProperty or an IfcPhysicalQuantity
 * @return {?{name: string, value: string}} It as a row; null for one with no name or value
 */
export function propertyRow(line) {
	const name = formatValue(line?.Name)
	if (name === '') {
		return null
	}
	let value = ''
	for (const field of VALUE_FIELDS) {
		value = formatValue(line[field])
		if (value !== '') {
			break
		}
	}
	if (value === '' && (line.LowerBoundValue || line.UpperBoundValue)) {
		value = `${formatValue(line.LowerBoundValue)} – ${formatValue(line.UpperBoundValue)}`
	}
	return value === '' ? null : { name, value }
}

/**
 * Open an IFC file to read element properties from.
 *
 * @param {Blob} file - The IFC file
 * @return {Promise<{describe: Function, read: (expressID: number) => Promise<object>, dispose: () => void}>}
 *   `describe(expressIDs)` gives what the tree names and groups elements by;
 *   `read(expressID)` resolves to `{sets: [{name, fromType, properties: [{name, value}]}]}`;
 *   `dispose()` frees the model, which holds the file's memory
 */
export async function openIfcProperties(file) {
	const api = await createIfcApi()
	const modelID = api.OpenModel(new Uint8Array(await file.arrayBuffer()))
	let open = true

	/**
	 * @param {object} set - An IfcPropertySet or IfcElementQuantity
	 * @param {boolean} fromType - Whether it belongs to the element's type
	 * @return {?{name: string, fromType: boolean, properties: {name: string, value: string}[]}}
	 */
	const readSet = (set, fromType) => {
		const members = set.HasProperties ?? set.Quantities ?? []
		const properties = []
		for (const member of members.slice(0, MAX_PROPERTIES)) {
			const row = propertyRow(api.GetLine(modelID, member.value, false))
			if (row) {
				properties.push(row)
			}
		}
		const name = formatValue(set.Name) || t('threedviewer', 'Properties')
		return properties.length > 0 ? { name, fromType, properties } : null
	}

	/**
	 * @param {number} expressID - A line of the file
	 * @return {string} Its type in words, such as "Wall"
	 */
	const typeLabelOf = (expressID) => {
		try {
			return ifcTypeLabel(api.GetNameFromTypeCode(api.GetLineType(modelID, expressID)))
		} catch {
			return ''
		}
	}

	// What the elements are made of: each line read at most once, materials being shared
	// by many elements
	const materialLines = new Map()
	const materialLine = (id) => {
		if (!materialLines.has(id)) {
			let line = null
			try {
				line = api.GetLine(modelID, id, false) ?? null
			} catch { /* a line it cannot read names nothing */ }
			materialLines.set(id, line)
		}
		return materialLines.get(id)
	}
	const materialName = (id) => (Number.isFinite(id) ? formatValue(materialLine(id)?.Name) : '')

	// The file's length unit, for a layer's thickness: '' when it says none or one unknown
	let lengthSymbol = null
	const lengthUnit = () => {
		if (lengthSymbol !== null) {
			return lengthSymbol
		}
		lengthSymbol = ''
		try {
			const assignments = api.GetLineIDsWithType(modelID, IFCUNITASSIGNMENT)
			for (let i = 0; i < assignments.size() && lengthSymbol === ''; i++) {
				for (const unitID of refs(api.GetLine(modelID, assignments.get(i), false)?.Units)) {
					const unit = api.GetLine(modelID, unitID, false)
					if (unit?.UnitType?.value !== 'LENGTHUNIT') {
						continue
					}
					const name = String(unit.Name?.value ?? '')
					if (name === 'METRE') {
						lengthSymbol = unit.Prefix?.value ? (LENGTH_PREFIXES[unit.Prefix.value] ?? '') : 'm'
					} else {
						lengthSymbol = CONVERTED_LENGTHS[name.toLowerCase()] ?? ''
					}
					break
				}
			}
		} catch { /* no unit: the thickness as a number */ }
		return lengthSymbol
	}
	const thicknessOf = (layer) => {
		const value = formatValue(layer?.LayerThickness)
		return value === '' ? '' : [value, lengthUnit()].filter(Boolean).join(' ')
	}
	const joined = (...parts) => parts.filter((part) => part !== '').join(', ')

	/**
	 * A material, a list of them, a set of layers, profiles or constituents (or the use of a
	 * set), as rows. A set that names itself, or past two steps, gives nothing.
	 *
	 * @param {number} id - What the relation names
	 * @param {number} [depth] - How many uses were followed to get here
	 * @return {{name: string, value: string}[]} The rows
	 */
	const materialRowsOf = (id, depth = 0) => {
		const line = materialLine(id)
		if (!line || depth > 2) {
			return []
		}
		const listed = (ids, row) => ids.slice(0, MAX_MATERIAL_ROWS).map((part, i) => row(materialLine(part), i + 1)).filter((r) => r.value !== '')
		if (line.ForLayerSet || line.ForProfileSet) {
			return materialRowsOf((line.ForLayerSet ?? line.ForProfileSet).value, depth + 1)
		}
		if (line.MaterialLayers) {
			return listed(refs(line.MaterialLayers), (layer, n) => ({
				name: formatValue(layer?.Name) || t('threedviewer', 'Layer {n}', { n }),
				value: joined(materialName(layer?.Material?.value), thicknessOf(layer)),
			}))
		}
		if (line.MaterialProfiles) {
			return listed(refs(line.MaterialProfiles), (profile, n) => ({
				name: formatValue(profile?.Name) || t('threedviewer', 'Profile {n}', { n }),
				value: joined(materialName(profile?.Material?.value), formatValue(materialLine(profile?.Profile?.value)?.ProfileName)),
			}))
		}
		if (line.MaterialConstituents) {
			return listed(refs(line.MaterialConstituents), (constituent, n) => ({
				name: formatValue(constituent?.Name) || formatValue(constituent?.Category) || t('threedviewer', 'Constituent {n}', { n }),
				value: materialName(constituent?.Material?.value),
			}))
		}
		const value = line.Materials
			? refs(line.Materials).slice(0, MAX_MATERIAL_ROWS).map(materialName).filter(Boolean).join(', ')
			: formatValue(line.Name)
		return value === '' ? [] : [{ name: t('threedviewer', 'Material'), value }]
	}
	const materialRows = new Map()
	const rowsOfMaterial = (id) => {
		if (!materialRows.has(id)) {
			materialRows.set(id, materialRowsOf(id))
		}
		return materialRows.get(id)
	}

	let links = null
	/**
	 * Which material each element and each type is given, and the type of each element: the
	 * file's relations read once. The first relation naming an element is its own.
	 *
	 * @param {function(): Promise<boolean>} [turn] - Given the browser a turn when due; false
	 *   once the model is closed
	 * @return {Promise<?{own: Map<number, number>, typeOf: Map<number, number>}>} null once closed
	 */
	const materialLinks = async (turn = async () => true) => {
		if (links) {
			return links
		}
		const own = new Map()
		const typeOf = new Map()
		for (const [type, record] of [
			[IFCRELASSOCIATESMATERIAL, (relation) => {
				const material = relation?.RelatingMaterial?.value
				if (Number.isFinite(material)) {
					for (const object of refs(relation.RelatedObjects)) {
						if (!own.has(object)) {
							own.set(object, material)
						}
					}
				}
			}],
			[IFCRELDEFINESBYTYPE, (relation) => {
				const typeID = relation?.RelatingType?.value
				if (Number.isFinite(typeID)) {
					for (const object of refs(relation.RelatedObjects)) {
						typeOf.set(object, typeID)
					}
				}
			}],
		]) {
			let relations
			try {
				relations = api.GetLineIDsWithType(modelID, type)
			} catch {
				continue
			}
			for (let i = 0; i < relations.size(); i++) {
				try {
					record(api.GetLine(modelID, relations.get(i), false))
				} catch { /* a relation it cannot read gives nothing */ }
				if (!await turn()) {
					return null
				}
			}
		}
		links = { own, typeOf }
		return links
	}

	/**
	 * What an element is made of: its own material, or its type's.
	 *
	 * @param {{own: Map<number, number>, typeOf: Map<number, number>}} found - From materialLinks
	 * @param {number} expressID - The element
	 * @return {?{name: string, fromType: boolean, properties: {name: string, value: string}[]}} The set
	 */
	const materialSet = ({ own, typeOf }, expressID) => {
		const typeID = typeOf.get(expressID)
		const fromType = !own.has(expressID) && own.has(typeID)
		const id = own.has(expressID) ? own.get(expressID) : own.get(typeID)
		const properties = Number.isFinite(id) ? rowsOfMaterial(id) : []
		return properties.length > 0 ? { name: t('threedviewer', 'Material'), fromType, properties } : null
	}

	return {
		/**
		 * The name, type and global ID of each element, and which storey, building or space
		 * contains it. One relation lists many elements, so the containers are a handful of
		 * lines, not one per element.
		 *
		 * @param {Iterable<number>} expressIDs - The elements the model drew
		 * @return {{elements: Map<number, object>, containerOf: Map<number, number>, containers: Map<number, object>}} The elements,
		 *   the container of each, and each container's name and type
		 */
		describe(expressIDs) {
			const elements = new Map()
			const containerOf = new Map()
			const containers = new Map()
			if (!open) {
				return { elements, containerOf, containers }
			}
			for (const expressID of expressIDs) {
				let line = null
				try {
					line = api.GetLine(modelID, expressID, false)
				} catch { /* a line it cannot read is listed by its type */ }
				elements.set(expressID, {
					expressID,
					typeLabel: typeLabelOf(expressID),
					name: typeof line?.Name?.value === 'string' ? line.Name.value : '',
					globalId: typeof line?.GlobalId?.value === 'string' ? line.GlobalId.value : '',
				})
			}
			try {
				const relations = api.GetLineIDsWithType(modelID, IFCRELCONTAINEDINSPATIALSTRUCTURE)
				for (let i = 0; i < relations.size(); i++) {
					const relation = api.GetLine(modelID, relations.get(i), false)
					const container = relation?.RelatingStructure?.value
					if (!Number.isFinite(container)) {
						continue
					}
					if (!containers.has(container)) {
						const line = api.GetLine(modelID, container, false)
						containers.set(container, {
							expressID: container,
							typeLabel: typeLabelOf(container),
							name: line?.Name?.value || line?.LongName?.value || typeLabelOf(container),
						})
					}
					for (const element of relation.RelatedElements ?? []) {
						containerOf.set(element.value, container)
					}
				}
			} catch {
				// Without the spatial structure the elements are listed flat
			}
			return { elements, containerOf, containers }
		},

		async read(expressID) {
			if (!open) {
				return { sets: [] }
			}
			const sets = []
			const attributes = []
			const line = api.GetLine(modelID, expressID, false)
			for (const key of ATTRIBUTES) {
				const value = formatValue(line?.[key])
				if (value !== '') {
					attributes.push({ name: key, value })
				}
			}
			if (attributes.length > 0) {
				sets.push({ name: t('threedviewer', 'Attributes'), fromType: false, properties: attributes })
			}
			const found = await materialLinks()
			const material = found && materialSet(found, expressID)
			if (material) {
				sets.push(material)
			}
			for (const [fromType, includeTypes] of [[false, false], [true, true]]) {
				let found = []
				try {
					found = await api.properties.getPropertySets(modelID, expressID, false, includeTypes)
				} catch {
					// A type that lists no property sets makes web-ifc throw: nothing from it
				}
				for (const set of found.slice(0, MAX_SETS)) {
					const read = readSet(set, fromType)
					if (read) {
						sets.push(read)
					}
				}
			}
			return { sets }
		},

		/**
		 * Every element's attributes, property sets and quantities, and those of its type, for
		 * the filter to search: one pass over the file's relations, each set and each property
		 * line read once and shared by every element it belongs to, and a relation of nothing
		 * the model drew skipped. The browser gets a turn every INDEX_SLICE_MS.
		 *
		 * @param {Iterable<number>} expressIDs - The elements the model drew, storeys included
		 * @return {Promise<Map<number, Array<Array<{name: string, value: string, text: string}>>>>}
		 *   Each element's lists of properties; empty once the model is closed
		 */
		async index(expressIDs) {
			const index = new Map()
			const wanted = new Set(expressIDs)
			let sliceStart = performance.now()
			// Whether the browser is due a turn; and the turn, after which the model may have
			// been closed
			const due = () => performance.now() - sliceStart > INDEX_SLICE_MS
			const pause = () => new Promise((resolve) => setTimeout(() => {
				sliceStart = performance.now()
				resolve(open)
			}, 0))
			// As `read` keeps them: the attributes, then the first MAX_SETS of the element's own
			// sets and of its type's, empty ones counted, so the filter finds what the panel shows
			const counts = new Map()
			const add = (expressID, list, kind) => {
				if (!wanted.has(expressID)) {
					return
				}
				if (kind === 'own' || kind === 'type') {
					if (!counts.has(expressID)) {
						counts.set(expressID, { own: 0, type: 0 })
					}
					const count = counts.get(expressID)
					if (count[kind] >= MAX_SETS) {
						return
					}
					count[kind]++
				}
				if (list.length === 0) {
					return
				}
				if (!index.has(expressID)) {
					index.set(expressID, [])
				}
				index.get(expressID).push(list)
			}
			// Exporters often write a set per element and share the property lines between
			// them, so both are read once
			const properties = new Map()
			const propertyOf = (lineID) => {
				if (!properties.has(lineID)) {
					let property = null
					try {
						const row = propertyRow(api.GetLine(modelID, lineID, false))
						property = row ? searchable(row.name, row.value) : null
					} catch { /* a property it cannot read is not searched */ }
					properties.set(lineID, property)
				}
				return properties.get(lineID)
			}
			const sets = new Map()
			const listOf = (setID) => {
				if (!sets.has(setID)) {
					let list = []
					try {
						const set = api.GetLine(modelID, setID, false)
						const members = set?.HasProperties ?? set?.Quantities ?? []
						list = refs(members.slice(0, MAX_PROPERTIES)).map(propertyOf).filter(Boolean)
					} catch { /* a set it cannot read has nothing to search */ }
					sets.set(setID, list)
				}
				return sets.get(setID)
			}

			if (!open) {
				return index
			}
			for (const expressID of wanted) {
				let line = null
				try {
					line = api.GetLine(modelID, expressID, false)
				} catch { /* an element it cannot read has no attributes */ }
				add(expressID, ATTRIBUTES
					.map((key) => searchable(key, formatValue(line?.[key])))
					.filter((property) => property.value !== ''), 'attributes')
				if (due() && !await pause()) {
					return new Map()
				}
			}
			for (const [type, kind, setsOf] of [
				[IFCRELDEFINESBYPROPERTIES, 'own', (relation) => refs(relation.RelatingPropertyDefinition)],
				[IFCRELDEFINESBYTYPE, 'type', (relation) => {
					const typeID = relation.RelatingType?.value
					return Number.isFinite(typeID) ? refs(api.GetLine(modelID, typeID, false)?.HasPropertySets) : []
				}],
			]) {
				let relations
				try {
					relations = api.GetLineIDsWithType(modelID, type)
				} catch {
					continue
				}
				for (let i = 0; i < relations.size(); i++) {
					try {
						const relation = api.GetLine(modelID, relations.get(i), false)
						const objects = refs(relation?.RelatedObjects).filter((object) => wanted.has(object))
						const lists = objects.length > 0 ? setsOf(relation).map(listOf) : []
						for (const object of objects) {
							lists.forEach((list) => add(object, list, kind))
						}
					} catch { /* a relation it cannot read gives nothing */ }
					if (due() && !await pause()) {
						return new Map()
					}
				}
			}
			// What each is made of, as the panel lists it
			const found = await materialLinks(async () => !due() || pause())
			if (!found) {
				return new Map()
			}
			for (const expressID of wanted) {
				const material = materialSet(found, expressID)
				if (material) {
					add(expressID, material.properties.map(({ name, value }) => searchable(name, value)), 'material')
				}
			}
			return index
		},

		dispose() {
			if (open) {
				open = false
				try { api.CloseModel(modelID) } catch { /* already closed */ }
			}
		},
	}
}
