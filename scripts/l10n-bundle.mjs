/**
 * Builds the browser's translation bundle, l10n/<lang>.js, from the l10n/<lang>.json that
 * Transifex writes. Nextcloud's PHP reads the .json; the browser is given only the .js
 * (OCP\Util::addScript queues l10n/<lang>.js for the app), so without it the interface
 * stays in English whatever the translators did.
 *
 * Both files hold only entries Nextcloud can use. A plural must have exactly as many forms
 * as its language: with too few (Arabic has six), the browser throws for most counts and
 * PHP picks a wrong form or throws. A file that does not state its plural form keeps no
 * plural, since the count cannot be known. A pipe character makes PHP show "Can not use
 * pipe character in translations" instead, and an empty translation leaves the text blank.
 * Dropped entries show in English.
 */

/**
 * @param {string|undefined} pluralForm - A language file's "nplurals=…; plural=…;"
 * @return {number} How many forms a plural has in that language, 0 when it does not say
 */
export function pluralCount(pluralForm) {
	const match = /nplurals\s*=\s*(\d+)/.exec(pluralForm ?? '')
	return match ? Number(match[1]) : 0
}

/**
 * @param {Record<string, string|string[]>} translations - A language file's translations
 * @param {number} count - How many forms a plural has in that language
 * @return {Record<string, string|string[]>} The entries Nextcloud can use, in their order
 */
export function usableTranslations(translations, count) {
	const text = (value) => typeof value === 'string' && value !== '' && !value.includes('|')
	const usable = (value) => Array.isArray(value)
		? count > 0 && value.length === count && value.every(text)
		: text(value)
	return Object.fromEntries(Object.entries(translations ?? {}).filter(([, value]) => usable(value)))
}

/**
 * @param {string} app - The app id
 * @param {Record<string, string|string[]>} translations - The entries to register
 * @param {string} pluralForm - The language's "nplurals=…; plural=…;"
 * @return {string} l10n/<lang>.js, in the layout Nextcloud's translation tool writes
 */
export function renderBundle(app, translations, pluralForm) {
	const entries = Object.entries(translations)
		.map(([key, value]) => `    ${JSON.stringify(key)} : ${JSON.stringify(value)}`)
		.join(',\n')
	return `OC.L10N.register(\n    ${JSON.stringify(app)},\n    {\n${entries}\n},\n${JSON.stringify(pluralForm ?? '')});\n`
}
