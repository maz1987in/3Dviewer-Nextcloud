/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * What a STEP file says about its products: each one's id (its part number), description,
 * revision and the attributes a CAD user gave it, read from the file's text (ISO 10303-21)
 * and kept on the parts OCCT named after it, for the Parts panel. OCCT itself passes on
 * names and colours only.
 *
 * An attribute written as a measure (a mass, a length) is kept with its unit's symbol, read
 * from the unit's instances: SI, converted from another, named in context, or derived.
 *
 * OCCT names a product's node after the product's name, or its id when the name is empty;
 * a name two products share is matched by neither, so no part shows another's data.
 *
 * Plain module, no DOM and no translations: the thumbnail worker runs the STEP loader too.
 */

import { setFileProperties } from '../utils/fileProperties.js'
import { pushAll } from '../utils/arrayHelpers.js'

/** The instances read; every other one is passed over unparsed. */
const WANTED = new Set([
	'PRODUCT',
	'PRODUCT_DEFINITION_FORMATION',
	'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE',
	'PRODUCT_DEFINITION',
	'PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS',
	'PRODUCT_DEFINITION_SHAPE',
	'PROPERTY_DEFINITION',
	'PROPERTY_DEFINITION_REPRESENTATION',
	'REPRESENTATION',
	'DESCRIPTIVE_REPRESENTATION_ITEM',
	'VALUE_REPRESENTATION_ITEM',
	// Which version of a product has a shape
	'SHAPE_DEFINITION_REPRESENTATION',
	// Measures and their units
	'MEASURE_REPRESENTATION_ITEM',
	'SI_UNIT',
	'CONVERSION_BASED_UNIT',
	'CONTEXT_DEPENDENT_UNIT',
	'DERIVED_UNIT',
	'DERIVED_UNIT_ELEMENT',
])

/**
 * @param {string} first - The name of a complex instance's first part
 * @return {boolean} Whether it is read: a unit or a measure item. Part 21 lists the parts
 *   in alphabetical order, so `(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(…))` is read and the
 *   B-spline curves and surfaces most complex instances are, `(BOUNDED_CURVE() …)`, are not.
 */
const isWantedComplex = (first) => first.endsWith('_UNIT') || first === 'MEASURE_REPRESENTATION_ITEM'

/** Simple units whose first parameter is their dimensions, which a complex part leaves out */
const NAMED_UNITS = new Set(['SI_UNIT', 'CONVERSION_BASED_UNIT', 'CONTEXT_DEPENDENT_UNIT'])

const SI_PREFIXES = new Map(Object.entries({
	EXA: 'E', PETA: 'P', TERA: 'T', GIGA: 'G', MEGA: 'M', KILO: 'k', HECTO: 'h', DECA: 'da',
	DECI: 'd', CENTI: 'c', MILLI: 'm', MICRO: 'µ', NANO: 'n', PICO: 'p', FEMTO: 'f', ATTO: 'a',
}))

const SI_NAMES = new Map(Object.entries({
	METRE: 'm', GRAM: 'g', SECOND: 's', AMPERE: 'A', KELVIN: 'K', MOLE: 'mol', CANDELA: 'cd',
	RADIAN: 'rad', STERADIAN: 'sr', HERTZ: 'Hz', NEWTON: 'N', PASCAL: 'Pa', JOULE: 'J',
	WATT: 'W', COULOMB: 'C', VOLT: 'V', FARAD: 'F', OHM: 'Ω', SIEMENS: 'S', WEBER: 'Wb',
	TESLA: 'T', HENRY: 'H', DEGREE_CELSIUS: '°C', LUMEN: 'lm', LUX: 'lx', BECQUEREL: 'Bq',
	GRAY: 'Gy', SIEVERT: 'Sv',
}))

/** Symbols of units converted from another, by their name in capitals */
const CONVERTED = new Map(Object.entries({
	INCH: 'in', FOOT: 'ft', YARD: 'yd', MILE: 'mi', POUND: 'lb', OUNCE: 'oz', DEGREE: '°',
}))

/** The deepest a derived unit's units are followed; past it, as in a loop, it is unread */
const MAX_UNIT_DEPTH = 4

/** The most elements a derived unit may have, and the longest a symbol may be, to be read */
const MAX_UNIT_ELEMENTS = 16
const MAX_UNIT_LENGTH = 64

/** A unit symbol made of several words, units or powers */
const COMPOUND = /[/·^\s⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/

const SUPERSCRIPTS = new Map([...'0123456789'].map((digit, i) => [digit, '⁰¹²³⁴⁵⁶⁷⁸⁹'[i]]).concat([['-', '⁻']]))

/**
 * @param {number} exponent - A unit's power
 * @return {string} It as written after the unit: nothing for 1, a superscript for a whole
 *   number short enough to write out (1e21 is written "1e+21"), `^x` otherwise
 */
function power(exponent) {
	if (exponent === 1) {
		return ''
	}
	return Number.isSafeInteger(exponent) ? [...String(exponent)].map((c) => SUPERSCRIPTS.get(c)).join('') : `^${exponent}`
}

/** Where a statement may end, or a string or a comment begin. */
const STOP = /[';/]/g

/** The start of an instance: its number and its type (empty for a complex instance). */
const HEAD = /#(\d+)\s*=\s*([A-Za-z0-9_]*)/y

/** The start of a complex instance's parameters: the name of its first part. */
const FIRST_PART = /\(\s*([A-Za-z0-9_]+)/y

/** How much of a file is decoded at a time, so its text is never held whole. */
const PIECE_BYTES = 8 * 1024 * 1024

/** The longest an instance read for its parameters may be; past it, it is passed over. */
const MAX_KEPT = 16 * 1024 * 1024

/** The most text before a statement's `#n=TYPE` is known; past it, it is no instance. */
const MAX_HEAD = 4096

// Where the reader is: in a statement's own text, in a string or in a comment, or on a
// character whose meaning the next one decides, at the end of a piece
const CODE = 0
const STRING = 1
const STRING_QUOTE = 2
const COMMENT = 3
const COMMENT_STAR = 4
const SLASH = 5

/**
 * @param {string} text - The start of a statement
 * @return {?{id: number, type: string, first?: string, at: number}|false|undefined} Its
 *   instance's number, type (empty for a complex instance, with the name of its first part)
 *   and where its parameters begin; false when it is none; undefined when its start has not
 *   all come yet
 */
function headOf(text) {
	let first = 0
	for (;;) {
		while (first < text.length && /\s/.test(text[first])) {
			first++
		}
		if (!text.startsWith('/*', first)) {
			break
		}
		const end = text.indexOf('*/', first + 2)
		if (end === -1) {
			return undefined
		}
		first = end + 2
	}
	// Nothing yet, or the `/` that may begin a comment
	if (first === text.length || (first === text.length - 1 && text[first] === '/')) {
		return undefined
	}
	HEAD.lastIndex = first
	const head = HEAD.exec(text)
	if (!head) {
		return text[first] === '#' && /^#\d*\s*=?\s*$/.test(text.slice(first)) ? undefined : false
	}
	const at = HEAD.lastIndex
	if (at === text.length) {
		return undefined
	}
	if (head[2] !== '') {
		return { id: Number(head[1]), type: head[2], at }
	}
	FIRST_PART.lastIndex = at
	const part = FIRST_PART.exec(text)
	if (!part) {
		return /^(?:\(\s*)?$/.test(text.slice(at)) ? undefined : false
	}
	return FIRST_PART.lastIndex < text.length ? { id: Number(head[1]), type: '', first: part[1], at } : undefined
}

/**
 * A reader of a file's statements, handed its text in pieces. Every character is read once,
 * whatever the pieces: a string and a comment are passed over whole, carried from one piece
 * to the next, so text in one is never taken for an instance and a `;` in one ends nothing,
 * and no file, however it is made, takes longer than its length to read. Only the text of
 * an instance of a wanted type is kept, up to MAX_KEPT; statements that are not instances,
 * the header's among them, are passed over.
 *
 * @param {(type: string, first?: string) => boolean} wanted - Whether an instance of a type
 *   is read; for a complex instance, of an empty type, by the name of its first part
 * @param {(id: number, type: string, parameters: string) => void} visit - Called for each
 *   instance read, with its number, its type and the text of its parameters
 * @return {(piece: string) => void} Takes the next piece of the text
 */
function statementReader(wanted, visit) {
	let mode = CODE
	// The statement's text so far, while it may be a wanted instance; and whether it may
	let kept = ''
	let keeping = true
	// Its head, once known
	let head

	const decide = () => {
		if (head === undefined) {
			head = headOf(kept)
			if (head === undefined && kept.length > MAX_HEAD) {
				head = false
			}
		}
		if (head === false || (head && !wanted(head.type, head.first)) || kept.length > MAX_KEPT) {
			keeping = false
			kept = ''
		}
	}
	const end = () => {
		if (keeping) {
			decide()
		}
		if (keeping && head) {
			visit(head.id, head.type, kept.slice(head.at))
		}
		kept = ''
		keeping = true
		head = undefined
	}

	return (piece) => {
		let from = 0
		let i = 0
		const n = piece.length
		while (i < n) {
			if (mode === STRING) {
				const quote = piece.indexOf("'", i)
				if (quote === -1) {
					i = n
				} else if (quote + 1 === n) {
					mode = STRING_QUOTE
					i = n
				} else if (piece.charCodeAt(quote + 1) === 39) {
					i = quote + 2
				} else {
					mode = CODE
					i = quote + 1
				}
				continue
			}
			if (mode === STRING_QUOTE) {
				// The quote that ended the last piece: escaped if this one starts with another
				if (piece.charCodeAt(i) === 39) {
					mode = STRING
					i++
				} else {
					mode = CODE
				}
				continue
			}
			if (mode === COMMENT) {
				const close = piece.indexOf('*/', i)
				if (close === -1) {
					mode = piece.charCodeAt(n - 1) === 42 ? COMMENT_STAR : COMMENT
					i = n
				} else {
					mode = CODE
					i = close + 2
				}
				continue
			}
			if (mode === COMMENT_STAR || mode === SLASH) {
				const star = mode === SLASH ? 42 : 47
				const closes = piece.charCodeAt(i) === star
				mode = closes ? (mode === SLASH ? COMMENT : CODE) : (mode === SLASH ? CODE : COMMENT)
				if (closes) {
					i++
				}
				continue
			}
			STOP.lastIndex = i
			const stop = STOP.exec(piece)
			if (!stop) {
				i = n
				continue
			}
			i = stop.index + 1
			if (stop[0] === "'") {
				mode = STRING
			} else if (stop[0] === '/') {
				if (i === n) {
					mode = SLASH
				} else if (piece.charCodeAt(i) === 42) {
					mode = COMMENT
					i++
				}
			} else {
				if (keeping) {
					kept += piece.slice(from, stop.index)
				}
				end()
				from = i
			}
		}
		if (keeping) {
			kept += piece.slice(from)
			decide()
		}
	}
}

/**
 * @param {string} raw - A string's text between its quotes, its `''` already made `'`
 * @return {string} It, with Part 21's encodings decoded
 */
export function decodeStepString(raw) {
	if (!raw.includes('\\')) {
		return raw
	}
	let out = ''
	let i = 0
	while (i < raw.length) {
		if (raw[i] === '\\') {
			if (raw.startsWith('\\\\', i)) {
				out += '\\'
				i += 2
				continue
			}
			const wide = raw.startsWith('\\X2\\', i) ? 4 : raw.startsWith('\\X4\\', i) ? 8 : 0
			if (wide) {
				const end = raw.indexOf('\\X0\\', i + 4)
				const hex = raw.slice(i + 4, end === -1 ? raw.length : end)
				for (let j = 0; j + wide <= hex.length; j += wide) {
					out += String.fromCodePoint(parseInt(hex.slice(j, j + wide), 16))
				}
				i = end === -1 ? raw.length : end + 4
				continue
			}
			if (raw.startsWith('\\X\\', i)) {
				out += String.fromCharCode(parseInt(raw.slice(i + 3, i + 5), 16))
				i += 5
				continue
			}
			if (raw.startsWith('\\S\\', i) && i + 3 < raw.length) {
				out += String.fromCharCode(raw.charCodeAt(i + 3) + 128)
				i += 4
				continue
			}
			// A code page for \S\ that follows (\PA\): ISO 8859-1 is assumed throughout
			if (raw[i + 1] === 'P' && raw[i + 3] === '\\') {
				i += 4
				continue
			}
		}
		out += raw[i]
		i++
	}
	return out
}

/**
 * Parameters of an instance, as values: a string, a number, `{ref}`, `{enum}`, a typed
 * value `{type, value}`, a list, or null for `$` and `*`.
 *
 * @param {string} text - The instance's text after its type: "(…)"; for a complex
 *   instance, its parts: "(A(…) B(…))"
 * @param {boolean} [complex] - Whether it is a complex instance
 * @return {Array|Map<string, Array>} Its parameters; a complex instance's by part
 * @throws {SyntaxError} When it is not one STEP knows
 */
function parseParameters(text, complex = false) {
	let i = 0
	const fail = () => {
		throw new SyntaxError(`Unexpected "${text[i] ?? 'end'}" in a STEP instance`)
	}
	// Spaces and comments, which may come between any two parameters
	const space = () => {
		for (;;) {
			while (i < text.length && /\s/.test(text[i])) {
				i++
			}
			if (text[i] !== '/' || text[i + 1] !== '*') {
				return
			}
			const end = text.indexOf('*/', i + 2)
			if (end === -1) {
				fail()
			}
			i = end + 2
		}
	}
	// A list and a value hold each other: declared, so either may come first
	function list() {
		const values = []
		i++
		space()
		if (text[i] === ')') {
			i++
			return values
		}
		for (;;) {
			values.push(value())
			space()
			if (text[i] === ',') {
				i++
			} else if (text[i] === ')') {
				i++
				return values
			} else {
				fail()
			}
		}
	}
	function value() {
		space()
		const c = text[i]
		if (c === "'") {
			let raw = ''
			i++
			for (;;) {
				const end = text.indexOf("'", i)
				if (end === -1) {
					fail()
				}
				raw += text.slice(i, end)
				i = end + 1
				if (text[i] !== "'") {
					return decodeStepString(raw)
				}
				raw += "'"
				i++
			}
		}
		if (c === '(') {
			return list()
		}
		if (c === '#') {
			const match = /^#(\d+)/.exec(text.slice(i, i + 24))
			if (!match) {
				fail()
			}
			i += match[0].length
			return { ref: Number(match[1]) }
		}
		if (c === '$' || c === '*') {
			i++
			return null
		}
		if (c === '.') {
			const end = text.indexOf('.', i + 1)
			if (end === -1) {
				fail()
			}
			const name = text.slice(i + 1, end)
			i = end + 1
			return { enum: name }
		}
		const number = /^[+-]?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?/.exec(text.slice(i, i + 40))
		if (number) {
			i += number[0].length
			return Number(number[0])
		}
		const type = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i, i + 80))
		if (type) {
			i += type[0].length
			space()
			if (text[i] !== '(') {
				fail()
			}
			const [inner] = list()
			return { type: type[0], value: inner }
		}
		return fail()
	}
	space()
	if (text[i] !== '(') {
		fail()
	}
	let parameters
	if (complex) {
		parameters = new Map()
		i++
		for (space(); text[i] !== ')'; space()) {
			const part = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i, i + 80))
			if (!part) {
				fail()
			}
			i += part[0].length
			space()
			if (text[i] !== '(') {
				fail()
			}
			parameters.set(part[0], list())
		}
		i++
	} else {
		parameters = list()
	}
	space()
	if (i < text.length) {
		fail()
	}
	return parameters
}

/**
 * @param {unknown} value - A parameter
 * @return {string} It, if it is a string; otherwise empty
 */
const text = (value) => (typeof value === 'string' ? value : '')

/**
 * @param {unknown} value - A parameter
 * @return {?number} The instance it refers to
 */
const ref = (value) => (value && typeof value === 'object' && Number.isInteger(value.ref) ? value.ref : null)

/**
 * @param {unknown} value - A value item's value: a typed value, mostly
 * @return {string|number|boolean|null} It, as the panel can show it; null for anything else
 */
function scalarOf(value) {
	const inner = value && typeof value === 'object' && 'type' in value ? value.value : value
	if (typeof inner === 'string' || (typeof inner === 'number' && Number.isFinite(inner))) {
		return inner
	}
	if (inner && typeof inner === 'object' && (inner.enum === 'T' || inner.enum === 'F')) {
		return inner.enum === 'T'
	}
	return null
}

/**
 * @param {string} name - A property definition's name
 * @return {boolean} Whether it is a validation property, written to check a translation
 */
const isValidation = (name) => name.toLowerCase().replace(/_/g, ' ').includes('validation property')

/**
 * Each product of a STEP file, by the name OCCT gives the parts it makes of it.
 *
 * @param {string|Iterable<string>} source - The file's text, whole or in pieces
 * @return {Map<string, ?{id: string, name: string, description: string, revision: string, groups: {name: string, properties: {name: string, value: string|number|boolean|{number: number, unit: string}}[]}[]}>}
 *   null for a name two products share; a measure's value is its number and its unit's symbol
 */
export function readStepProducts(source) {
	const instances = new Map()
	const wanted = (type, first) => (type === '' ? isWantedComplex(first) : WANTED.has(type))
	const read = statementReader(wanted, (id, type, parameters) => {
		try {
			instances.set(id, type === '' ? { type, parts: parseParameters(parameters, true) } : { type, parameters: parseParameters(parameters) })
		} catch {
			// An instance it cannot read is left out; the rest are read
		}
	})
	for (const piece of typeof source === 'string' ? [source] : source) {
		read(piece)
	}
	const of = (id, ...types) => {
		const instance = id === null ? null : instances.get(id)
		return instance && types.includes(instance.type) ? instance.parameters : null
	}

	// A unit's or a measure item's parts by name: a complex instance's, or a simple one's as
	// its only part, without the dimensions a simple named unit starts with
	const partsOf = (id) => {
		const instance = id === null ? null : instances.get(id)
		if (!instance) {
			return null
		}
		if (instance.parts) {
			return instance.parts
		}
		return new Map([[instance.type, NAMED_UNITS.has(instance.type) ? instance.parameters.slice(1) : instance.parameters]])
	}
	// A unit's symbol, or null when it cannot be read; worked out once for each unit and
	// depth, so units that refer to each other many times over cost no more than their
	// number. A unit and a derived unit's elements hold each other: declared, so either
	// may come first
	const symbols = new Map()
	function unitSymbol(id, depth = 0) {
		const key = `${id}:${depth}`
		if (!symbols.has(key)) {
			const symbol = readUnit(id, depth)
			symbols.set(key, symbol !== null && symbol.length <= MAX_UNIT_LENGTH ? symbol : null)
		}
		return symbols.get(key)
	}
	function readUnit(id, depth) {
		const parts = depth > MAX_UNIT_DEPTH ? null : partsOf(id)
		if (!parts) {
			return null
		}
		const si = parts.get('SI_UNIT')
		if (si) {
			const prefix = si[0] === null ? '' : SI_PREFIXES.get(si[0]?.enum)
			const name = SI_NAMES.get(si[1]?.enum)
			return prefix !== undefined && name ? prefix + name : null
		}
		const converted = parts.get('CONVERSION_BASED_UNIT')
		if (converted) {
			const name = text(converted[0]).trim()
			return name === '' ? null : CONVERTED.get(name.toUpperCase()) ?? name
		}
		const named = parts.get('CONTEXT_DEPENDENT_UNIT')
		if (named) {
			return text(named[0]).trim() || null
		}
		const derived = parts.get('DERIVED_UNIT')?.[0]
		return Array.isArray(derived) ? derivedSymbol(derived, depth) : null
	}
	// A derived unit's symbol from its elements: kg/m³, m², s⁻¹
	function derivedSymbol(elements, depth) {
		if (elements.length > MAX_UNIT_ELEMENTS) {
			return null
		}
		const above = []
		const below = []
		for (const element of elements) {
			const parameters = of(ref(element), 'DERIVED_UNIT_ELEMENT')
			const exponent = parameters?.[1]
			const unit = parameters ? unitSymbol(ref(parameters[0]), depth + 1) : null
			if (unit === null || typeof exponent !== 'number' || !Number.isFinite(exponent)) {
				return null
			}
			if (exponent !== 0) {
				// A unit of several words, units or powers of its own is put in brackets before it is
				// raised or combined: (m²)², (US gallon)/s
				const bare = COMPOUND.test(unit) && (elements.length > 1 || exponent !== 1) ? `(${unit})` : unit
				;(exponent > 0 ? above : below).push({ unit: bare, exponent })
			}
		}
		if (above.length === 0) {
			return below.length === 0 ? null : below.map(({ unit, exponent }) => unit + power(exponent)).join('·')
		}
		const numerator = above.map(({ unit, exponent }) => unit + power(exponent)).join('·')
		return below.length === 0 ? numerator : `${numerator}/${below.map(({ unit, exponent }) => unit + power(-exponent)).join('·')}`
	}
	// A measure item's name, number and unit; null for anything else, or one it cannot read
	const measureOf = (id) => {
		const instance = id === null ? null : instances.get(id)
		let name, value, unit
		if (instance?.type === 'MEASURE_REPRESENTATION_ITEM') {
			[name, value, unit] = instance.parameters
		} else if (instance?.parts?.has('MEASURE_REPRESENTATION_ITEM')) {
			const item = instance.parts.get('REPRESENTATION_ITEM')
			const withUnit = instance.parts.get('MEASURE_WITH_UNIT')
			if (!item || !withUnit) {
				return null
			}
			[name] = item
			;[value, unit] = withUnit
		} else {
			return null
		}
		const number = scalarOf(value)
		const symbol = typeof number === 'number' ? unitSymbol(ref(unit)) : null
		return symbol === null ? null : { name: text(name), value: { number, unit: symbol } }
	}

	const products = new Map()
	for (const [id, { type, parameters }] of instances) {
		if (type === 'PRODUCT') {
			products.set(id, {
				id: text(parameters[0]),
				name: text(parameters[1]),
				description: text(parameters[2]),
				revision: '',
				groups: new Map(),
				// The definition shown: of the version that has a shape, as OCCT draws it
				definition: null,
			})
		}
	}
	const FORMATIONS = ['PRODUCT_DEFINITION_FORMATION', 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE']
	// A definition written with its documents is a definition, its parameters first the same
	const DEFINITIONS = ['PRODUCT_DEFINITION', 'PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS']
	// The product a definition is of
	const productOfDefinition = (id) => {
		const definition = of(id, ...DEFINITIONS)
		const formation = definition ? of(ref(definition[2]), ...FORMATIONS) : null
		return formation ? products.get(ref(formation[2])) ?? null : null
	}
	// The definition a definition, or a definition's shape, is
	const definitionOf = (id) => {
		const shape = of(id, 'PRODUCT_DEFINITION_SHAPE')
		const at = shape ? ref(shape[2]) : id
		return of(at, ...DEFINITIONS) ? at : null
	}
	const shaped = new Set()
	for (const [, { type, parameters }] of instances) {
		if (type === 'SHAPE_DEFINITION_REPRESENTATION') {
			const definition = definitionOf(ref(parameters[0]))
			if (definition !== null) {
				shaped.add(definition)
			}
		}
	}
	// Each product's definition: its first with a shape, or else its first
	for (const [id, { type }] of instances) {
		const product = DEFINITIONS.includes(type) ? productOfDefinition(id) : null
		if (product && (product.definition === null || (shaped.has(id) && !shaped.has(product.definition)))) {
			product.definition = id
		}
	}
	// The version of a product drawn: its definition's
	const drawnFormation = (product) => (product.definition === null ? null : ref(of(product.definition, ...DEFINITIONS)[2]))
	for (const [id, { type, parameters }] of instances) {
		const product = FORMATIONS.includes(type) ? products.get(ref(parameters[2])) : null
		if (!product) {
			continue
		}
		if (drawnFormation(product) === id || (!product.revision && product.definition === null)) {
			product.revision = text(parameters[0]).trim()
		}
	}
	// The product whose shown version a property is of: given to its definition, the
	// definition's shape or the version itself. Another version's properties are not the
	// drawn one's; a product with no definition shows those of any version.
	const shownOwner = (id) => {
		const defined = definitionOf(id)
		if (defined !== null) {
			const product = productOfDefinition(defined)
			return product?.definition === defined ? product : null
		}
		const formation = of(id, ...FORMATIONS)
		const product = formation ? products.get(ref(formation[2])) ?? null : null
		return product && (product.definition === null || drawnFormation(product) === id) ? product : null
	}
	for (const [, { type, parameters }] of instances) {
		if (type !== 'PROPERTY_DEFINITION_REPRESENTATION') {
			continue
		}
		const definition = of(ref(parameters[0]), 'PROPERTY_DEFINITION')
		const representation = of(ref(parameters[1]), 'REPRESENTATION')
		if (!definition || !representation || isValidation(text(definition[0]))) {
			continue
		}
		const product = shownOwner(ref(definition[2]))
		if (!product) {
			continue
		}
		const properties = []
		for (const item of Array.isArray(representation[1]) ? representation[1] : []) {
			const descriptive = of(ref(item), 'DESCRIPTIVE_REPRESENTATION_ITEM')
			if (descriptive) {
				properties.push({ name: text(descriptive[0]), value: text(descriptive[1]) })
				continue
			}
			const measure = measureOf(ref(item))
			if (measure) {
				properties.push(measure)
				continue
			}
			const valued = of(ref(item), 'VALUE_REPRESENTATION_ITEM')
			const value = valued ? scalarOf(valued[1]) : null
			if (value !== null) {
				properties.push({ name: text(valued[0]), value })
			}
		}
		if (properties.length === 0) {
			continue
		}
		const name = text(definition[0]) || text(representation[0])
		if (!product.groups.has(name)) {
			product.groups.set(name, [])
		}
		pushAll(product.groups.get(name), properties)
	}

	const byName = new Map()
	for (const product of products.values()) {
		const key = product.name.trim() || product.id.trim()
		if (key === '') {
			continue
		}
		const data = {
			id: product.id,
			name: product.name,
			description: product.description,
			revision: product.revision,
			groups: [...product.groups].map(([name, properties]) => ({ name, properties })),
		}
		byName.set(key, byName.has(key) ? null : data)
	}
	return byName
}

/**
 * @param {Uint8Array} bytes - A file
 * @yields {string} Its text as UTF-8, PIECE_BYTES at a time: a file of hundreds of
 *   megabytes is never one string, which would hold it twice over, or four times over in
 *   the two bytes a character V8 gives text with any character past Latin-1
 */
function* decodedPieces(bytes) {
	const decoder = new TextDecoder('utf-8')
	for (let i = 0; i < bytes.length; i += PIECE_BYTES) {
		yield decoder.decode(bytes.subarray(i, i + PIECE_BYTES), { stream: i + PIECE_BYTES < bytes.length })
	}
}

/**
 * @param {Uint8Array} bytes - A STEP file
 * @return {ReturnType<typeof readStepProducts>} Its products, by name
 */
export function readProducts(bytes) {
	return readStepProducts(decodedPieces(bytes))
}

/**
 * Keep each product's data on the parts named after it.
 *
 * @param {object} root - The model OCCT's result was built into (a THREE.Object3D)
 * @param {ReturnType<typeof readStepProducts>} products - The file's products, by name
 * @return {number} How many parts were given data
 */
export function attachStepProducts(root, products) {
	let count = 0
	if (products.size === 0) {
		return count
	}
	root.traverse((node) => {
		const product = node !== root && typeof node.name === 'string' ? products.get(node.name.trim()) : null
		if (product) {
			setFileProperties(node, {
				kind: 'step',
				id: product.id,
				description: product.description,
				revision: product.revision,
				groups: product.groups,
			})
			count++
		}
	})
	return count
}
