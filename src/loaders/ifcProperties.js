/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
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
import { IFCPROJECT, IFCRELAGGREGATES, IFCRELASSIGNSTOGROUP, IFCRELASSIGNSTOGROUPBYFACTOR, IFCRELASSOCIATESCLASSIFICATION, IFCRELASSOCIATESMATERIAL, IFCRELCONTAINEDINSPATIALSTRUCTURE, IFCRELDEFINESBYPROPERTIES, IFCRELDEFINESBYTYPE, IFCRELNESTS, IFCUNITASSIGNMENT } from 'web-ifc'
import { createIfcApi, ifcTypeLabel } from './ifcRuntime.js'
import { wholesOf } from './ifcWholes.js'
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

/** The symbols of IFC's SI units and their prefixes. */
const SI_PREFIXES = { EXA: 'E', PETA: 'P', TERA: 'T', GIGA: 'G', MEGA: 'M', KILO: 'k', HECTO: 'h', DECA: 'da', DECI: 'd', CENTI: 'c', MILLI: 'm', MICRO: 'µ', NANO: 'n', PICO: 'p', FEMTO: 'f', ATTO: 'a' }
const SI_UNITS = {
	METRE: 'm', SQUARE_METRE: 'm²', CUBIC_METRE: 'm³', GRAM: 'g', SECOND: 's', AMPERE: 'A', KELVIN: 'K', DEGREE_CELSIUS: '°C', MOLE: 'mol', CANDELA: 'cd',
	RADIAN: 'rad', STERADIAN: 'sr', HERTZ: 'Hz', NEWTON: 'N', PASCAL: 'Pa', JOULE: 'J', WATT: 'W', COULOMB: 'C', VOLT: 'V', FARAD: 'F', OHM: 'Ω',
	SIEMENS: 'S', WEBER: 'Wb', TESLA: 'T', HENRY: 'H', LUMEN: 'lm', LUX: 'lx', BECQUEREL: 'Bq', GRAY: 'Gy', SIEVERT: 'Sv',
}
/** The symbols of units converted from SI ones, by their name, as exporters write it. */
const CONVERTED_UNITS = {
	foot: 'ft', feet: 'ft', inch: 'in', yard: 'yd', mile: 'mi',
	'square foot': 'ft²', 'square feet': 'ft²', 'square inch': 'in²', 'square yard': 'yd²', 'square mile': 'mi²', acre: 'ac',
	'cubic foot': 'ft³', 'cubic feet': 'ft³', 'cubic inch': 'in³', 'cubic yard': 'yd³', gallon: 'gal', litre: 'L', liter: 'L',
	pound: 'lb', ounce: 'oz', degree: '°', 'degree fahrenheit': '°F', fahrenheit: '°F', hour: 'h', day: 'd',
}
/** Measures that have no unit. */
const UNITLESS = new Set(['COUNT', 'RATIO', 'NORMALISEDRATIO', 'PARAMETERVALUE', 'NUMERIC', 'CONTEXTDEPENDENT', 'DESCRIPTIVE', 'COMPLEXNUMBER'])

/** How many materials or layers of one element are listed at most. */
const MAX_MATERIAL_ROWS = 50
// The most classification references listed for one element
const MAX_CLASSIFICATION_ROWS = 20
// How far a reference's sources are followed to find its classification system
const MAX_SOURCE_STEPS = 8
// The most groups listed for one element
const MAX_GROUP_ROWS = 20

/**
 * A group's kind, by its class as web-ifc names it, and where its rows go: systems first,
 * then circuits, zones, assets, and any other group.
 *
 * @param {string} className - Such as "IfcDistributionSystem"
 * @return {{rank: number, name: string}} Its kind
 */
function groupKind(className) {
	switch (String(className).toUpperCase()) {
	case 'IFCSYSTEM':
	case 'IFCDISTRIBUTIONSYSTEM':
	case 'IFCBUILDINGSYSTEM':
	case 'IFCBUILTSYSTEM': // IFC4X3's name for IfcBuildingSystem
		// TRANSLATORS: A building's system an IFC element is part of, such as its supply air or its facade
		return { rank: 0, name: t('threedviewer', 'System') }
	case 'IFCDISTRIBUTIONCIRCUIT':
	case 'IFCELECTRICALCIRCUIT': // IFC2X3's
		// TRANSLATORS: An electrical circuit an IFC element is on
		return { rank: 1, name: t('threedviewer', 'Circuit') }
	case 'IFCZONE':
		// TRANSLATORS: A zone of a building a space is in, such as a fire zone or a tenancy
		return { rank: 2, name: t('threedviewer', 'Zone') }
	case 'IFCASSET':
		// TRANSLATORS: An asset, as a facility manager keeps it, that an IFC element belongs to
		return { rank: 3, name: t('threedviewer', 'Asset') }
	default:
		// TRANSLATORS: Any other group of IFC elements an element belongs to
		return { rank: 4, name: t('threedviewer', 'Group') }
	}
}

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
 * A unit's symbol: an SI unit with its prefix ("mm", "m²", "kg", "kPa"), or a unit converted
 * from one, by its name ("ft", "lb", "°").
 *
 * @param {?object} unit - An IfcSIUnit or IfcConversionBasedUnit, as web-ifc reads it
 * @return {string} The symbol; '' for a unit without one known here (a derived unit, say)
 */
export function unitSymbol(unit) {
	const name = unit?.Name?.value
	if (typeof name !== 'string') {
		return ''
	}
	if (unit.ConversionFactor !== undefined) {
		return CONVERTED_UNITS[name.toLowerCase().replace(/_/g, ' ')] ?? ''
	}
	if (!('Prefix' in unit)) {
		// An IfcContextDependentUnit: its name is the file's own, whatever it says
		return ''
	}
	const base = SI_UNITS[name] ?? ''
	const prefix = unit.Prefix?.value
	return prefix ? (base && SI_PREFIXES[prefix] ? SI_PREFIXES[prefix] + base : '') : base
}

/**
 * The kind of unit a measure is in, from its type: an IfcPositiveLengthMeasure is in the
 * file's LENGTHUNIT.
 *
 * @param {?object} wrapped - A value as web-ifc reads it, with its type's name
 * @return {?string} The unit's type, such as 'LENGTHUNIT'; null for a value that has none
 */
export function measureUnitType(wrapped) {
	const match = /^IFC(?:POSITIVE|NONNEGATIVE)?([A-Z]+)MEASURE$/.exec(String(wrapped?.name ?? ''))
	return match && !UNITLESS.has(match[1]) ? `${match[1]}UNIT` : null
}

/**
 * A value with its unit: "200 mm", "20 °C", and a degree of angle without a space, "15°".
 *
 * @param {string} value - The value in words
 * @param {string} symbol - Its unit's symbol, or ''
 * @return {string} Both
 */
export function withUnit(value, symbol) {
	if (value === '' || !symbol) {
		return value
	}
	return symbol === '°' ? `${value}°` : `${value} ${symbol}`
}

/**
 * @param {object} line - An IfcProperty or an IfcPhysicalQuantity
 * @param {function(object, object): string} [unitOf] - The symbol of a value's unit, given the
 *   value and the line it is on; none by default
 * @return {?{name: string, value: string}} It as a row; null for one with no name or value
 */
export function propertyRow(line, unitOf = () => '') {
	const name = formatValue(line?.Name)
	if (name === '') {
		return null
	}
	let value = ''
	for (const field of VALUE_FIELDS) {
		value = formatValue(line[field])
		if (value !== '') {
			if (typeof line[field]?.value === 'number') {
				value = withUnit(value, unitOf(line[field], line))
			} else if (Array.isArray(line[field]) && line[field].every((item) => typeof item?.value === 'number' && item.name === line[field][0].name)) {
				// A list of numbers of one measure: its unit once, after the last
				value = withUnit(value, unitOf(line[field][0], line))
			}
			break
		}
	}
	if (value === '' && (line.LowerBoundValue || line.UpperBoundValue)) {
		const lower = formatValue(line.LowerBoundValue)
		const upper = formatValue(line.UpperBoundValue)
		const bound = line.UpperBoundValue ?? line.LowerBoundValue
		const unit = typeof bound?.value === 'number' ? unitOf(bound, line) : ''
		if (lower !== '' && upper !== '') {
			value = withUnit(`${lower} – ${upper}`, unit)
		} else if (lower !== '') {
			value = `≥ ${withUnit(lower, unit)}`
		} else if (upper !== '') {
			value = `≤ ${withUnit(upper, unit)}`
		}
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
	// by many elements. A reference that is not there is not asked for: web-ifc logs an
	// error for it.
	const materialLines = new Map()
	const materialLine = (id) => {
		if (!Number.isFinite(id)) {
			return null
		}
		if (!materialLines.has(id)) {
			let line = null
			try {
				line = api.GetLine(modelID, id, false) ?? null
			} catch { /* a line it cannot read names nothing */ }
			materialLines.set(id, line)
		}
		return materialLines.get(id)
	}
	const materialName = (id) => formatValue(materialLine(id)?.Name)

	// The file's units, by kind: the project's; the other assignments' only in a file whose
	// project gives none (an IFC4 project library assigns its own, which are not the
	// project's); read once
	let units = null
	const fileUnits = () => {
		if (units) {
			return units
		}
		units = new Map()
		try {
			let candidates = []
			const projects = api.GetLineIDsWithType(modelID, IFCPROJECT)
			for (let i = 0; i < projects.size(); i++) {
				candidates.push(api.GetLine(modelID, projects.get(i), false)?.UnitsInContext?.value)
			}
			candidates = candidates.filter(Number.isFinite)
			if (candidates.length === 0) {
				const assignments = api.GetLineIDsWithType(modelID, IFCUNITASSIGNMENT)
				for (let i = 0; i < assignments.size(); i++) {
					candidates.push(assignments.get(i))
				}
			}
			for (const id of candidates) {
				for (const unitID of refs(api.GetLine(modelID, id, false)?.Units)) {
					const unit = api.GetLine(modelID, unitID, false)
					const type = unit?.UnitType?.value
					if (typeof type === 'string' && !units.has(type)) {
						units.set(type, unitSymbol(unit))
					}
				}
			}
		} catch { /* no units: values as numbers */ }
		return units
	}
	// The symbol of a value's unit: the property's or quantity's own, or the file's for its kind
	const unitOf = (wrapped, line) => {
		// An enumerated value's unit is its enumeration's
		const own = (line?.Unit ?? (Number.isFinite(line?.EnumerationReference?.value) ? materialLine(line.EnumerationReference.value)?.Unit : null))?.value
		if (Number.isFinite(own)) {
			return unitSymbol(materialLine(own))
		}
		const type = measureUnitType(wrapped)
		return type ? (fileUnits().get(type) ?? '') : ''
	}
	/**
	 * @param {object} set - An IfcPropertySet or IfcElementQuantity
	 * @param {boolean} fromType - Whether it belongs to the element's type
	 * @return {?{name: string, fromType: boolean, properties: {name: string, value: string}[]}}
	 */
	const readSet = (set, fromType) => {
		const members = set.HasProperties ?? set.Quantities ?? []
		const properties = []
		for (const member of members.slice(0, MAX_PROPERTIES)) {
			const row = propertyRow(api.GetLine(modelID, member.value, false), unitOf)
			if (row) {
				properties.push(row)
			}
		}
		const name = formatValue(set.Name) || t('threedviewer', 'Properties')
		return properties.length > 0 ? { name, fromType, properties } : null
	}

	const thicknessOf = (layer) => withUnit(formatValue(layer?.LayerThickness), fileUnits().get('LENGTHUNIT') ?? '')
	const joined = (...parts) => parts.filter((part) => part !== '').join(', ')

	// A layer, a profile and a constituent as a row, in a set or given alone
	const layerRow = (layer, n) => ({
		name: formatValue(layer?.Name) || t('threedviewer', 'Layer {n}', { n }),
		value: joined(materialName(layer?.Material?.value), thicknessOf(layer)),
	})
	const profileRow = (profile, n) => ({
		name: formatValue(profile?.Name) || t('threedviewer', 'Profile {n}', { n }),
		value: joined(materialName(profile?.Material?.value), formatValue(materialLine(profile?.Profile?.value)?.ProfileName)),
	})
	const constituentRow = (constituent, n) => ({
		name: formatValue(constituent?.Name) || formatValue(constituent?.Category) || t('threedviewer', 'Constituent {n}', { n }),
		value: materialName(constituent?.Material?.value),
	})

	/**
	 * What a relation names, as rows, read by its fields rather than its class: the use of a
	 * set, a set of layers, profiles or constituents, one of those alone, a list, or a
	 * material. A set that names itself, or past two steps, gives nothing.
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
		const listed = (field, row) => refs(field).slice(0, MAX_MATERIAL_ROWS)
			.map((part, i) => row(materialLine(part), i + 1))
			.filter(({ value }) => value !== '')
		if ('ForProfileEndSet' in line) {
			// A tapered member: its profiles at its start, and at its end where they differ
			const start = materialRowsOf(line.ForProfileSet?.value, depth + 1)
			const end = line.ForProfileEndSet?.value === line.ForProfileSet?.value ? [] : materialRowsOf(line.ForProfileEndSet?.value, depth + 1)
			if (end.length === 0 || JSON.stringify(end) === JSON.stringify(start)) {
				return start
			}
			return [
				// The name as the file gives it: t() would escape it, and Vue escapes what it draws
				...start.map(({ name, value }) => ({ name: t('threedviewer', '{name} at the start', { name }, undefined, { escape: false, sanitize: false }), value })),
				...end.map(({ name, value }) => ({ name: t('threedviewer', '{name} at the end', { name }, undefined, { escape: false, sanitize: false }), value })),
			]
		}
		if ('ForLayerSet' in line || 'ForProfileSet' in line) {
			return materialRowsOf((line.ForLayerSet ?? line.ForProfileSet)?.value, depth + 1)
		}
		if ('MaterialLayers' in line) {
			return listed(line.MaterialLayers, layerRow)
		}
		if ('MaterialProfiles' in line) {
			return listed(line.MaterialProfiles, profileRow)
		}
		if ('MaterialConstituents' in line) {
			return listed(line.MaterialConstituents, constituentRow)
		}
		const alone = 'LayerThickness' in line ? layerRow : 'Profile' in line ? profileRow : 'Material' in line ? constituentRow : null
		if (alone) {
			return [alone(line, 1)].filter(({ value }) => value !== '')
		}
		const value = 'Materials' in line
			? refs(line.Materials).slice(0, MAX_MATERIAL_ROWS).map(materialName).filter(Boolean).join(', ')
			: formatValue(line.Name)
		return value === '' ? [] : [{ name: t('threedviewer', 'Material'), value }]
	}
	const materialRows = new Map()
	const rowsOfMaterial = (id) => {
		if (!Number.isFinite(id)) {
			return []
		}
		if (!materialRows.has(id)) {
			materialRows.set(id, materialRowsOf(id))
		}
		return materialRows.get(id)
	}

	/**
	 * What an element is made of: its own material, or, with nothing listed of its own, its
	 * type's.
	 *
	 * @param {?number} ownID - What the element's relation names
	 * @param {function(): ?number} typeMaterial - What its type's names, asked only when needed
	 * @return {?{name: string, fromType: boolean, properties: {name: string, value: string}[]}} The set
	 */
	const materialSet = (ownID, typeMaterial) => {
		const own = rowsOfMaterial(ownID)
		if (own.length > 0) {
			return { name: t('threedviewer', 'Material'), fromType: false, properties: own }
		}
		const typed = rowsOfMaterial(typeMaterial())
		return typed.length > 0 ? { name: t('threedviewer', 'Material'), fromType: true, properties: typed } : null
	}

	// A classification system: an IfcClassification, which has a source or an edition and,
	// unlike a reference, no source of its own
	const isSystem = (line) => !('ReferencedSource' in line) && ('Source' in line || 'Edition' in line)
	// The name of the system a reference belongs to, up its sources; '' if they end elsewhere
	const systemOf = (line) => {
		const seen = new Set()
		for (let step = 0; step <= MAX_SOURCE_STEPS && line; step++) {
			if (isSystem(line)) {
				return formatValue(line.Name)
			}
			const next = line.ReferencedSource?.value
			if (!Number.isFinite(next) || seen.has(next)) {
				return ''
			}
			seen.add(next)
			line = materialLine(next)
		}
		return ''
	}
	// A row of what a relation classifies an element as: under its system's name, its code
	// (IFC4's Identification, IFC2X3's ItemReference) and title; an IFC2X3 notation's facets
	// Rows of a reference that gives only its location: it does not stand for a type's code
	const locatedOnly = new WeakSet()
	const classificationRow = (id) => {
		const line = materialLine(id)
		const unnamed = t('threedviewer', 'Classification')
		if (!line) {
			return null
		}
		if ('NotationFacets' in line) {
			const value = refs(line.NotationFacets).map((facet) => formatValue(materialLine(facet)?.NotationValue)).filter(Boolean).join(' ')
			return value === '' ? null : { name: unnamed, value }
		}
		if (isSystem(line)) {
			const value = formatValue(line.Name)
			return value === '' ? null : { name: unnamed, value }
		}
		const coded = [...new Set([formatValue(line.Identification ?? line.ItemReference), formatValue(line.Name)])].filter(Boolean).join(' – ')
		if (coded !== '') {
			return { name: systemOf(line) || unnamed, value: coded }
		}
		// The location of a reference that gives neither code nor title
		const location = formatValue(line.Location)
		if (location === '') {
			return null
		}
		const row = { name: systemOf(line) || unnamed, value: location }
		locatedOnly.add(row)
		return row
	}
	const classificationRows = (ids) => [...new Set(ids)]
		.map(classificationRow)
		.filter(Boolean)
		.slice(0, MAX_CLASSIFICATION_ROWS)
	/**
	 * How an element is classified: its own references, and its type's in the systems it has
	 * none of its own in (an element's code in a system stands for its type's there).
	 *
	 * @param {number[]} ownIDs - What the element's relations name
	 * @param {function(): number[]} typeIDs - What its type's name
	 * @return {{name: string, fromType: boolean, properties: {name: string, value: string}[]}[]} Its own set and its type's, those that list anything
	 */
	const classificationSets = (ownIDs, typeIDs) => {
		const own = classificationRows(ownIDs)
		const systems = new Set(own.filter((row) => !locatedOnly.has(row)).map((row) => row.name))
		const typed = classificationRows(typeIDs()).filter((row) => !systems.has(row.name))
		return [[false, own], [true, typed]]
			.filter(([, properties]) => properties.length > 0)
			.map(([fromType, properties]) => ({ name: t('threedviewer', 'Classification'), fromType, properties }))
	}

	// One element's own relations, which web-ifc gives as its inverse attributes, so a chosen
	// element is read without going through the file's relations
	const inverseOf = (id, key) => {
		try {
			return refs(api.GetLine(modelID, id, false, true, key)?.[key])
		} catch {
			return []
		}
	}
	// What an object's association relations name, by their field: RelatingMaterial, say
	const associatedBy = (relations, field) => relations
		.map((relationID) => materialLine(relationID)?.[field]?.value)
		.filter(Number.isFinite)
	// IFC4 names an element's type in IsTypedBy, IFC2X3 among IsDefinedBy, asked only if
	// IsTypedBy names none (each costs web-ifc a pass over that kind of relation)
	const typeOfElement = (id) => {
		for (const key of ['IsTypedBy', 'IsDefinedBy']) {
			const typeID = inverseOf(id, key)
				.map((relationID) => materialLine(relationID)?.RelatingType?.value)
				.find(Number.isFinite)
			if (typeID !== undefined) {
				return typeID
			}
		}
		return null
	}
	// A group an element is assigned to, as a row: its kind, and its name with its long name
	const groupRow = (id) => {
		const line = materialLine(id)
		if (!line) {
			return null
		}
		const name = formatValue(line.Name)
		const long = formatValue(line.LongName)
		const value = name && long && long !== name ? `${name} (${long})` : name || long
		if (value === '') {
			return null
		}
		let className = ''
		try {
			className = api.GetNameFromTypeCode(line.type)
		} catch { /* a group of a class it cannot name is a group */ }
		const kind = groupKind(className)
		return { id, rank: kind.rank, name: kind.name, value }
	}
	/**
	 * The groups an element is assigned to, each once: systems first, and each kind in the
	 * order of the groups in the file, so the panel and the filter list and cut the same.
	 *
	 * @param {number[]} ids - The groups its relations name
	 * @return {?{name: string, fromType: boolean, properties: {name: string, value: string}[]}} The set
	 */
	const groupSet = (ids) => {
		const properties = [...new Set(ids)]
			.map(groupRow)
			.filter(Boolean)
			.sort((a, b) => a.rank - b.rank || a.id - b.id)
			.slice(0, MAX_GROUP_ROWS)
			.map(({ name, value }) => ({ name, value }))
		return properties.length > 0 ? { name: t('threedviewer', 'Groups'), fromType: false, properties } : null
	}
	// Whether the file assigns anything to a group: if not, a chosen element is not asked
	let groups = null
	const fileGroups = () => {
		if (groups === null) {
			try {
				groups = api.GetLineIDsWithType(modelID, IFCRELASSIGNSTOGROUP).size() > 0
					|| api.GetLineIDsWithType(modelID, IFCRELASSIGNSTOGROUPBYFACTOR).size() > 0
			} catch {
				groups = false
			}
		}
		return groups
	}
	// Whether the file classifies anything: if not, a chosen element's type is not asked for it
	let classifies = null
	const fileClassifies = () => {
		if (classifies === null) {
			try {
				classifies = api.GetLineIDsWithType(modelID, IFCRELASSOCIATESCLASSIFICATION).size() > 0
			} catch {
				classifies = false
			}
		}
		return classifies
	}

	/**
	 * What each element and each type is associated with by one kind of relation, from the
	 * file's relations, for the filter: the first relation naming an object, or all of them
	 * in the file's order.
	 *
	 * @param {number} type - The relation's type: IFCRELASSOCIATESMATERIAL, say
	 * @param {string} field - The relation's field naming what it associates
	 * @param {boolean} all - Whether to keep each object's every one, not its first alone
	 * @param {function(): Promise<boolean>} turn - Gives the browser a turn when due; false
	 *   once the model is closed
	 * @return {Promise<?Map<number, number|number[]>>} Each object's; null once closed
	 */
	const links = new Map()
	const associations = async (type, field, all, turn) => {
		if (links.has(type)) {
			return links.get(type)
		}
		const own = new Map()
		let relations
		try {
			relations = api.GetLineIDsWithType(modelID, type)
		} catch {
			relations = { size: () => 0 }
		}
		for (let i = 0; i < relations.size(); i++) {
			try {
				const relation = api.GetLine(modelID, relations.get(i), false)
				const target = relation?.[field]?.value
				if (Number.isFinite(target)) {
					for (const object of refs(relation.RelatedObjects)) {
						if (!all) {
							if (!own.has(object)) {
								own.set(object, target)
							}
						} else if (own.has(object)) {
							own.get(object).push(target)
						} else {
							own.set(object, [target])
						}
					}
				}
			} catch { /* a relation it cannot read gives nothing */ }
			if (!await turn()) {
				return null
			}
		}
		links.set(type, own)
		return own
	}

	/**
	 * @return {Map<number, number>} From each piece to what it is a piece of, as the file's
	 *   relations say: those that make something of its pieces before those that only nest them
	 */
	const piecesOf = () => {
		const pieceOf = new Map()
		for (const type of [IFCRELNESTS, IFCRELAGGREGATES]) {
			try {
				const relations = api.GetLineIDsWithType(modelID, type)
				for (let i = 0; i < relations.size(); i++) {
					const relation = api.GetLine(modelID, relations.get(i), false)
					const whole = relation?.RelatingObject?.value
					if (Number.isFinite(whole)) {
						refs(relation.RelatedObjects).forEach((piece) => pieceOf.set(piece, whole))
					}
				}
			} catch { /* without them its elements are listed on their own */ }
		}
		return pieceOf
	}

	return {
		/**
		 * The name, type and global ID of each element, and which storey, building or space
		 * contains it. One relation lists many elements, so the containers are a handful of
		 * lines, not one per element. An element none of them contains may be a piece of one
		 * that is, such as a curtain wall's panel: what those are pieces of is described too.
		 *
		 * @param {Iterable<number>} expressIDs - The elements the model drew
		 * @return {{elements: Map<number, object>, containerOf: Map<number, number>, containers: Map<number, object>, wholeOf: Map<number, number>}} The elements,
		 *   the container of each, each container's name and type, and what each piece is a
		 *   piece of, itself among the elements
		 */
		describe(expressIDs) {
			const elements = new Map()
			const containerOf = new Map()
			const containers = new Map()
			if (!open) {
				return { elements, containerOf, containers, wholeOf: new Map() }
			}
			const addElement = (expressID, line) => elements.set(expressID, {
				expressID,
				typeLabel: typeLabelOf(expressID),
				name: typeof line?.Name?.value === 'string' ? line.Name.value : '',
				globalId: typeof line?.GlobalId?.value === 'string' ? line.GlobalId.value : '',
			})
			const addContainer = (expressID, line) => containers.set(expressID, {
				expressID,
				typeLabel: typeLabelOf(expressID),
				name: line?.Name?.value || line?.LongName?.value || typeLabelOf(expressID),
			})
			const drawn = [...expressIDs]
			for (const expressID of drawn) {
				let line = null
				try {
					line = api.GetLine(modelID, expressID, false)
				} catch { /* a line it cannot read is listed by its type */ }
				addElement(expressID, line)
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
						addContainer(container, api.GetLine(modelID, container, false))
					}
					for (const element of relation.RelatedElements ?? []) {
						containerOf.set(element.value, container)
					}
				}
			} catch {
				// Without the spatial structure the elements are listed flat
			}
			if (drawn.every((expressID) => containerOf.has(expressID))) {
				return { elements, containerOf, containers, wholeOf: new Map() }
			}
			const kinds = new Map()
			const kindOf = (expressID) => {
				if (!kinds.has(expressID)) {
					let line = null
					try {
						line = api.GetLine(modelID, expressID, false)
					} catch { /* what it cannot read holds nothing */ }
					// Of what has pieces, only places and the project have a long name
					let kind = line?.LongName === undefined ? 'whole' : 'place'
					if (!line || line.UnitsInContext !== undefined) {
						kind = 'none'
					} else if (kind === 'place') {
						addContainer(expressID, line)
					} else {
						addElement(expressID, line)
					}
					kinds.set(expressID, kind)
				}
				return kinds.get(expressID)
			}
			return { elements, containerOf, containers, wholeOf: wholesOf(drawn, containerOf, piecesOf(), kindOf) }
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
			// The element's associations, and its type's, each asked of web-ifc once, when needed
			const own = inverseOf(expressID, 'HasAssociations')
			let typed = null
			const typeAssociations = () => {
				if (typed === null) {
					const typeID = typeOfElement(expressID)
					typed = typeID === null ? [] : inverseOf(typeID, 'HasAssociations')
				}
				return typed
			}
			const material = materialSet(associatedBy(own, 'RelatingMaterial')[0], () => associatedBy(typeAssociations(), 'RelatingMaterial')[0])
			if (material) {
				sets.push(material)
			}
			if (fileClassifies()) {
				sets.push(...classificationSets(associatedBy(own, 'RelatingClassification'), () => associatedBy(typeAssociations(), 'RelatingClassification')))
			}
			const grouped = fileGroups() ? groupSet(associatedBy(inverseOf(expressID, 'HasAssignments'), 'RelatingGroup')) : null
			if (grouped) {
				sets.push(grouped)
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
						const row = propertyRow(api.GetLine(modelID, lineID, false), unitOf)
						property = row ? searchable(row.name, row.value) : null
					} catch { /* a property it cannot read is not searched */ }
					properties.set(lineID, property)
				}
				return properties.get(lineID)
			}
			// Each element's type, for the material of an element with none of its own
			const typeOf = new Map()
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
						if (kind === 'type' && Number.isFinite(relation?.RelatingType?.value)) {
							objects.forEach((object) => typeOf.set(object, relation.RelatingType.value))
						}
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
			const turn = async () => !due() || pause()
			const made = await associations(IFCRELASSOCIATESMATERIAL, 'RelatingMaterial', false, turn)
			// How each is classified, as the panel lists it
			const classed = made && await associations(IFCRELASSOCIATESCLASSIFICATION, 'RelatingClassification', true, turn)
			// And the groups each is in, by either kind of relation
			const assigned = classed && await associations(IFCRELASSIGNSTOGROUP, 'RelatingGroup', true, turn)
			const assignedByFactor = assigned && await associations(IFCRELASSIGNSTOGROUPBYFACTOR, 'RelatingGroup', true, turn)
			const groupLists = new Map()
			if (!assignedByFactor) {
				return new Map()
			}
			for (const expressID of wanted) {
				const material = materialSet(made.get(expressID), () => made.get(typeOf.get(expressID)))
				if (material) {
					add(expressID, material.properties.map(({ name, value }) => searchable(name, value)), 'material')
				}
				for (const classification of classificationSets(classed.get(expressID) ?? [], () => classed.get(typeOf.get(expressID)) ?? [])) {
					add(expressID, classification.properties.map(({ name, value }) => searchable(name, value)), 'classification')
				}
				const groupIDs = [...new Set([...(assigned.get(expressID) ?? []), ...(assignedByFactor.get(expressID) ?? [])])].sort((a, b) => a - b)
				if (groupIDs.length > 0) {
					// One list for every element in the same groups: a system's thousands of ducts
					const key = groupIDs.join(',')
					if (!groupLists.has(key)) {
						groupLists.set(key, groupSet(groupIDs)?.properties.map(({ name, value }) => searchable(name, value)) ?? null)
					}
					if (groupLists.get(key)) {
						add(expressID, groupLists.get(key), 'groups')
					}
				}
				if (due() && !await pause()) {
					return new Map()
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
