/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A design's parameter sets: the settings its Customizer saved under a name, in a JSON file
 * beside it with its own name (`box.scad`, `box.json`), as OpenSCAD keeps them. OpenSCAD
 * writes every value as text: `"10"`, `"true"`, `"[1, 2, 3]"`, and a text as it is. A set
 * may hold settings the design no longer has, or values its Customizer could not set: those
 * are left out, as a view link's are (parameters.js `linkedValues`).
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getCurrentUser } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { getPublicShareContext } from '../composables/usePublicShare.js'
import { canCreateIn, canWrite, userFilesUrl } from '../utils/davFiles.js'
import { logger } from '../utils/logger.js'
import { filesUrl } from './fetchCompanions.js'
import { linkedValues } from './parameters.js'

/** The longest name a set may be given */
export const MAX_SET_NAME = 100

/**
 * @typedef {object} DesignPlace
 * @property {string} dir - The design's folder: from the user's root, or on a public link
 *   from the folder it shares
 * @property {string} name - Its file name
 */

/**
 * @typedef {object} ParameterSet
 * @property {string} name - What it is called
 * @property {object} values - Its settings by name, as the file holds them
 */

/**
 * @param {DesignPlace} place - The design
 * @return {string} The path of its sets' file
 */
export function setsPath({ dir, name }) {
	const folder = String(dir ?? '').replace(/\/+$/, '')
	return `${folder}/${String(name).replace(/\.scad$/i, '')}.json`
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * @param {string} text - A sets' file
 * @return {?object} What it holds; null for anything that is not a JSON object whose
 *   `parameterSets`, if it has them, are an object
 */
export function readSetsFile(text) {
	let file
	try {
		file = JSON.parse(text)
	} catch (error) {
		return null
	}
	return isObject(file) && (file.parameterSets === undefined || isObject(file.parameterSets)) ? file : null
}

/**
 * @param {?object} file - A sets' file, as readSetsFile reads it
 * @return {ParameterSet[]} Its sets, in its order
 */
export function setsIn(file) {
	return Object.entries(file?.parameterSets ?? {})
		.filter(([name, values]) => name.trim() !== '' && isObject(values))
		.map(([name, values]) => ({ name, values }))
}

/**
 * @param {import('./parameters.js').ScadParameter} parameter - A setting
 * @param {unknown} value - Its value in a set
 * @return {unknown} It as the Customizer holds it; undefined when it is none
 */
function decoded({ type }, value) {
	if (typeof value !== 'string') {
		return value
	}
	switch (type) {
	case 'number':
		return value.trim() === '' ? undefined : Number(value)
	case 'boolean':
		return { true: true, false: false }[value.trim()]
	case 'vector': {
		const inside = value.trim().match(/^\[(.*)\]$/s)?.[1]
		return inside?.trim() ? inside.split(',').map((number) => (number.trim() === '' ? NaN : Number(number))) : undefined
	}
	default:
		return value
	}
}

/**
 * @param {import('./parameters.js').ScadParameter[]} parameters - The settings the design offers
 * @param {object} values - A set's settings, by name
 * @return {object} Those that apply, by name, as the viewer draws with them
 */
export function setValues(parameters, values) {
	const given = parameters
		.filter(({ name }) => Object.hasOwn(values, name))
		.map((parameter) => [parameter.name, decoded(parameter, values[parameter.name])])
	return linkedValues(parameters, Object.fromEntries(given)) ?? {}
}

/**
 * @param {number|string|boolean|number[]} value - A setting's value
 * @return {string} It as OpenSCAD writes it in a set
 */
const encoded = (value) => (Array.isArray(value) ? `[${value.join(', ')}]` : String(value))

/**
 * Every setting the design offers, as chosen or as the file has it: OpenSCAD keeps them all
 * in a set, so the set stays as it was made when the design's own values change.
 *
 * @param {import('./parameters.js').ScadParameter[]} parameters - The settings
 * @param {object} values - Those chosen, by name
 * @return {object} The set's settings, by name, as OpenSCAD writes them
 */
export function encodeSet(parameters, values) {
	return Object.fromEntries(parameters.map(({ name, initial }) => [name, encoded(Object.hasOwn(values, name) ? values[name] : initial)]))
}

/**
 * Where the sets' file may be written: the user's own files, not a public link, which
 * shows the files to whoever has it.
 *
 * @return {?string} The user; null where nothing is saved
 */
const savingUser = () => (getPublicShareContext() ? null : getCurrentUser()?.uid ?? null)

/**
 * @param {DesignPlace} place - The design
 * @return {Promise<{sets: ParameterSet[], canSave: boolean}>} Its sets, none when there is no
 *   file of them or it can't be read; and whether a set may be saved: the file may be changed,
 *   or, with none yet, made in the folder
 */
export async function readParameterSets(place) {
	const urlOf = filesUrl()
	if (!urlOf) {
		return { sets: [], canSave: false }
	}
	const path = setsPath(place)
	let file = null
	let found = false
	try {
		const response = await fetch(urlOf(path), { credentials: 'same-origin' })
		found = response.ok
		file = found ? readSetsFile(await response.text()) : null
	} catch (error) {
		logger.warn('parameterSets', 'The design\'s parameter sets were not read', error)
	}
	const userId = savingUser()
	let canSave = false
	if (userId && (!found || file)) {
		canSave = found ? await canWrite(userId, path) : await canCreateIn(userId, place.dir || '/')
	}
	return { sets: setsIn(file), canSave }
}

/**
 * A file's ETag as Nextcloud compares it with `If-Match`. Apache's mod_deflate adds `-gzip`
 * to the ETag of an answer it compressed, as it compresses a JSON file, so that one would
 * never match; Nextcloud's own `OC-ETag` is left as it is.
 *
 * @param {object} headers - The answer's headers, their names in lower case
 * @return {?string} The ETag; null for none
 */
export function etagOf(headers) {
	return headers['oc-etag'] ?? headers.etag?.replace(/-(?:gzip|br|zstd)"$/, '"') ?? null
}

/** The sets' file holds something else, so a set is not written into it */
export class NotSetsFile extends Error {

	constructor(path) {
		super(`${path} is not a file of parameter sets`)
		this.name = 'NotSetsFile'
	}

}

/**
 * Save a set in the design's sets' file, made if there is none; one of the same name is
 * replaced, as OpenSCAD replaces it, and all else in the file is kept. The file is read
 * again first, and a change to it since (another tab, OpenSCAD on a synced folder) makes
 * the write fail with 412 and start over, so nothing saved there is lost.
 *
 * @param {DesignPlace} place - The design
 * @param {string} name - The set's name
 * @param {object} values - Its settings, by name, as encodeSet gives them
 * @param {object} [options] - Options
 * @param {number} [options.attempts] - How many times to read and write
 * @return {Promise<ParameterSet[]>} The sets now in the file
 */
export async function saveParameterSet(place, name, values, { attempts = 3 } = {}) {
	const userId = savingUser()
	if (!userId) {
		throw new Error('Parameter sets are saved only in your own files')
	}
	const path = setsPath(place)
	const url = userFilesUrl(userId, path)
	for (let attempt = 1; ; attempt++) {
		const current = await axios.get(url, {
			responseType: 'text',
			// The text as it is: axios would read JSON itself, and lose what is not JSON
			transformResponse: [(data) => data],
			validateStatus: (status) => status === 200 || status === 404,
		})
		const found = current.status === 200
		const file = found ? readSetsFile(current.data) : { parameterSets: {}, fileFormatVersion: '1' }
		if (!file) {
			throw new NotSetsFile(path)
		}
		file.parameterSets = { ...(file.parameterSets ?? {}), [name]: values }
		file.fileFormatVersion ??= '1'
		const etag = etagOf(current.headers ?? {})
		const headers = { 'Content-Type': 'application/json', ...(found ? (etag ? { 'If-Match': etag } : {}) : { 'If-None-Match': '*' }) }
		try {
			await axios.put(url, `${JSON.stringify(file, null, 4)}\n`, { headers })
			return setsIn(file)
		} catch (error) {
			if (error?.response?.status !== 412 || attempt >= attempts) {
				throw error
			}
		}
	}
}
