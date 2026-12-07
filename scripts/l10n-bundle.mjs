/**
 * Builds the browser's translation bundle, l10n/<lang>.js, from the l10n/<lang>.json that
 * Transifex writes. Nextcloud's PHP reads the .json; the browser is given only the .js
 * (OCP\Util::addScript queues l10n/<lang>.js for the app), so without it the interface
 * stays in English whatever the translators did.
 *
 * Both files hold only entries Nextcloud can use. A plural must have every form its
 * language has: Arabic has six, and a two-form entry from Transifex would leave n = 3
 * without a translation in the browser and make PHP choose a wrong form. An empty
 * translation makes PHP throw. Dropped entries show in English.
 */

/**
 * @param {string|undefined} pluralForm - A language file's "nplurals=…; plural=…;"
 * @return {number} How many forms a plural has in that language
 */
export function pluralCount(pluralForm) {
	const match = /nplurals\s*=\s*(\d+)/.exec(pluralForm ?? '')
	return match ? Number(match[1]) : 2
}

/**
 * @param {Record<string, string|string[]>} translations - A language file's translations
 * @param {number} count - How many forms a plural has in that language
 * @return {Record<string, string|string[]>} The entries Nextcloud can use, in their order
 */
export function usableTranslations(translations, count) {
	const usable = (value) => Array.isArray(value)
		? value.length === count && value.every(form => typeof form === 'string' && form !== '')
		: typeof value === 'string' && value !== ''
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
	return `OC.L10N.register(\n    ${JSON.stringify(app)},\n    {\n${entries}\n},\n${JSON.stringify(pluralForm)});\n`
}
