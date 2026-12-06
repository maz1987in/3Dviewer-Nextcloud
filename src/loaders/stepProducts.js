/**
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * What a STEP file says about its products: each one's id (its part number), description,
 * revision and the attributes a CAD user gave it, read from the file's text (ISO 10303-21)
 * and kept on the parts OCCT named after it, for the Parts panel. OCCT itself passes on
 * names and colours only.
 *
 * OCCT names a product's node after the product's name, or its id when the name is empty;
 * a name two products share is matched by neither, so no part shows another's data.
 *
 * Plain module, no DOM and no translations: the thumbnail worker runs the STEP loader too.
 */

import { setFileProperties } from '../utils/fileProperties.js'

/** The instances read; every other one is passed over unparsed. */
const WANTED = new Set([
	'PRODUCT',
	'PRODUCT_DEFINITION_FORMATION',
	'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE',
	'PRODUCT_DEFINITION',
	'PRODUCT_DEFINITION_SHAPE',
	'PROPERTY_DEFINITION',
	'PROPERTY_DEFINITION_REPRESENTATION',
	'REPRESENTATION',
	'DESCRIPTIVE_REPRESENTATION_ITEM',
	'VALUE_REPRESENTATION_ITEM',
])

/** Where a statement may end, or a string or a comment begin. */
const STOP = /[';/]/g

/** The start of an instance: its number and its type (empty for a complex instance). */
const HEAD = /#(\d+)\s*=\s*([A-Za-z0-9_]*)/y

/** How much of a file is decoded at a time, so its text is never held whole. */
const PIECE_BYTES = 8 * 1024 * 1024

/**
 * A reader of a file's statements, handed its text in pieces. Each statement is read once
 * from start to end: a string and a comment are passed over whole, so text in one is never
 * taken for an instance and a `;` in one ends nothing, and no file, however it is made,
 * takes longer than its length to read. Header statements, and every statement that is not
 * an instance, are passed over.
 *
 * @param {(id: number, type: string, parameters: string) => void} visit - Called for each
 *   instance with its number, its type and the text of its parameters
 * @return {(piece: string) => void} Takes the next piece of the text
 */
function statementReader(visit) {
	// The text of the statement not yet ended, and where in it to go on looking
	let pending = ''
	let at = 0
	return (piece) => {
		pending += piece
		let start = 0
		let waiting = false
		STOP.lastIndex = at
		for (let stop = STOP.exec(pending); stop; stop = STOP.exec(pending)) {
			if (stop[0] === "'") {
				// To the quote that ends the string: one that is not two quotes, an escaped one
				let next = stop.index + 1
				for (;;) {
					const end = pending.indexOf("'", next)
					if (end === -1 || end + 1 === pending.length) {
						waiting = true
						break
					}
					next = end + 1
					if (pending.charCodeAt(next) !== 39) {
						break
					}
					next++
				}
				if (waiting) {
					at = stop.index
					break
				}
				STOP.lastIndex = next
				continue
			}
			if (stop[0] === '/') {
				if (stop.index + 1 === pending.length) {
					waiting = true
					at = stop.index
					break
				}
				if (pending[stop.index + 1] === '*') {
					const end = pending.indexOf('*/', stop.index + 2)
					if (end === -1) {
						waiting = true
						at = stop.index
						break
					}
					STOP.lastIndex = end + 2
				}
				continue
			}
			// Past the spaces and comments before the instance; its comments are known closed
			let first = start
			for (;;) {
				while (first < stop.index && /\s/.test(pending[first])) {
					first++
				}
				const end = pending.startsWith('/*', first) ? pending.indexOf('*/', first + 2) : -1
				if (end === -1 || end > stop.index) {
					break
				}
				first = end + 2
			}
			HEAD.lastIndex = first
			const head = HEAD.exec(pending)
			if (head && HEAD.lastIndex <= stop.index) {
				visit(Number(head[1]), head[2], pending.slice(HEAD.lastIndex, stop.index))
			}
			start = stop.index + 1
		}
		if (!waiting) {
			at = pending.length
		}
		pending = pending.slice(start)
		at -= start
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
 * @param {string} text - The instance's text after its type: "(…)"
 * @return {Array} Its parameters
 * @throws {SyntaxError} When it is not one STEP knows
 */
function parseParameters(text) {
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
	const parameters = list()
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
 * @return {Map<string, ?{id: string, name: string, description: string, revision: string, groups: {name: string, properties: {name: string, value: string|number|boolean}[]}[]}>}
 *   null for a name two products share
 */
export function readStepProducts(source) {
	const instances = new Map()
	const read = statementReader((id, type, parameters) => {
		if (!WANTED.has(type)) {
			return
		}
		try {
			instances.set(id, { type, parameters: parseParameters(parameters) })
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

	const products = new Map()
	for (const [id, { type, parameters }] of instances) {
		if (type === 'PRODUCT') {
			products.set(id, {
				id: text(parameters[0]),
				name: text(parameters[1]),
				description: text(parameters[2]),
				revision: '',
				groups: new Map(),
			})
		}
	}
	// The product a version, a definition or a definition's shape is of
	const productOf = (id) => {
		let at = id
		const shape = of(at, 'PRODUCT_DEFINITION_SHAPE')
		if (shape) {
			at = ref(shape[2])
		}
		const definition = of(at, 'PRODUCT_DEFINITION')
		if (definition) {
			at = ref(definition[2])
		}
		const formation = of(at, 'PRODUCT_DEFINITION_FORMATION', 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE')
		return formation ? products.get(ref(formation[2])) ?? null : null
	}
	for (const [, { type, parameters }] of instances) {
		if (type === 'PRODUCT_DEFINITION_FORMATION' || type === 'PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE') {
			const product = products.get(ref(parameters[2]))
			if (product && !product.revision) {
				product.revision = text(parameters[0]).trim()
			}
		}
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
		const product = productOf(ref(definition[2]))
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
		product.groups.get(name).push(...properties)
	}

	const byName = new Map()
	for (const product of products.values()) {
		const key = product.name.trim() || product.id.trim()
		if (key === '') {
			continue
		}
		const data = { ...product, groups: [...product.groups].map(([name, properties]) => ({ name, properties })) }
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
 * Keep each product's data on the parts named after it.
 *
 * @param {object} root - The model OCCT's result was built into (a THREE.Object3D)
 * @param {ArrayBuffer|Uint8Array} buffer - The STEP file
 * @return {number} How many parts were given data
 */
export function attachStepProducts(root, buffer) {
	const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
	const products = readStepProducts(decodedPieces(bytes))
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
