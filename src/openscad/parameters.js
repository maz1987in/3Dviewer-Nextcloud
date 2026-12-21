/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The settings a design offers: the values at its top, as OpenSCAD's own Customizer reads
 * them, with the notes beside them saying what each may be.
 */

/**
 * @typedef {object} ScadParameter
 * @property {string} name - Its name in the design
 * @property {string} label - The name, readable
 * @property {string} caption - What the design says of it
 * @property {string} group - The group it is in
 * @property {'number'|'string'|'boolean'|'vector'} type - What it holds
 * @property {number|string|boolean|number[]} initial - The value in the file
 * @property {?{name: string, value: (number|string)}[]} options - Those to choose from, if it says
 * @property {?number} min - The least it may be
 * @property {?number} max - The most
 * @property {?number} step - Between one value and the next
 * @property {?number} maxLength - Of a text
 */

const NAME = /^[$\w]+$/
const numberOr = (value) => (Number.isFinite(value) ? value : null)
const isScalar = (value) => typeof value === 'string' || Number.isFinite(value)

/**
 * @param {object[]} listed - The settings as OpenSCAD lists them
 * @return {ScadParameter[]} Those the viewer can offer
 */
export function readParameters(listed) {
	const parameters = []
	for (const { name, caption, group, type, initial, options, min, max, step, maxLength } of Array.isArray(listed) ? listed : []) {
		const isVector = Array.isArray(initial) && initial.length > 0 && initial.every(Number.isFinite)
		const fits = isVector
			|| (type === 'number' && Number.isFinite(initial))
			|| (type === 'string' && typeof initial === 'string')
			|| (type === 'boolean' && typeof initial === 'boolean')
		if (!fits || !NAME.test(name)) {
			continue
		}
		const choices = (Array.isArray(options) ? options : []).filter((option) => isScalar(option?.value))
		parameters.push({
			name,
			label: name.replace(/_+/g, ' ').trim() || name,
			caption: String(caption ?? ''),
			group: String(group ?? ''),
			type: isVector ? 'vector' : type,
			initial,
			options: choices.length > 0 && !isVector ? choices.map(({ name: label, value }) => ({ name: String(label ?? value), value })) : null,
			min: numberOr(min),
			max: numberOr(max),
			step: step > 0 ? step : null,
			maxLength: maxLength > 0 ? maxLength : null,
		})
	}
	return parameters
}

/**
 * @param {number|string|boolean|number[]} value - A setting's value
 * @return {string} It as OpenSCAD writes it
 */
function literal(value) {
	if (Array.isArray(value)) {
		return `[${value.map(literal).join(',')}]`
	}
	return typeof value === 'string'
		? `"${value.replace(/[\\"]/g, '\\$&').replace(/\r?\n/g, '\\n')}"`
		: String(value)
}

/**
 * @param {ScadParameter[]} parameters - The settings a design offers
 * @param {object} values - Those chosen, by name
 * @return {string[]} The ones that differ from the file, as `name=value` in OpenSCAD's words
 */
export function changedSettings(parameters, values) {
	return parameters
		.filter(({ name, initial }) => name in values && literal(values[name]) !== literal(initial))
		.map(({ name }) => `${name}=${literal(values[name])}`)
}

/**
 * @param {ScadParameter[]} parameters - The settings a design offers
 * @param {object} values - Those chosen, by name
 * @return {?object} The ones that differ from the file, by name, as a view link carries
 *   them; null when none do
 */
export function changedValues(parameters, values) {
	const changed = parameters
		.filter(({ name, initial }) => Object.hasOwn(values, name) && literal(values[name]) !== literal(initial))
		.map(({ name }) => [name, values[name]])
	return changed.length > 0 ? Object.fromEntries(changed) : null
}

/**
 * @param {ScadParameter} parameter - A setting
 * @param {number} number - A number for it
 * @return {number} It, held to the limits the design gives, as the Customizer holds what is typed
 */
const held = ({ min, max }, number) => Math.min(Math.max(number, min ?? -Infinity), max ?? Infinity)

/**
 * @param {ScadParameter} parameter - A setting
 * @param {unknown} value - A value for it, from a link
 * @return {number|string|boolean|number[]|undefined} It, as the Customizer could have set it;
 *   undefined when it could not have
 */
function fitting(parameter, value) {
	const { type, initial, options, maxLength } = parameter
	if (options && !options.some((option) => option.value === value)) {
		return undefined
	}
	switch (type) {
	case 'number':
		return Number.isFinite(value) ? held(parameter, value) : undefined
	case 'string':
		return typeof value === 'string' && value.length <= (maxLength ?? Infinity) ? value : undefined
	case 'boolean':
		return typeof value === 'boolean' ? value : undefined
	case 'vector':
		return Array.isArray(value) && value.length === initial.length && value.every(Number.isFinite)
			? value.map((number) => held(parameter, number))
			: undefined
	default:
		return undefined
	}
}

/**
 * The settings a view link gives a design, as far as the design offers them. A link was
 * made for the file as it was, and can be edited by anyone, so a setting the design no
 * longer has, or a value its Customizer could not have set, is left out and the rest
 * still applies.
 *
 * @param {ScadParameter[]} parameters - The settings the design offers
 * @param {object} linked - Those a link gives, by name
 * @return {?object} Those that apply, by name; null when none do
 */
export function linkedValues(parameters, linked) {
	const values = parameters
		.filter(({ name }) => Object.hasOwn(linked, name))
		.map((parameter) => [parameter.name, fitting(parameter, linked[parameter.name])])
		.filter(([, value]) => value !== undefined)
	return values.length > 0 ? Object.fromEntries(values) : null
}
