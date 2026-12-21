/**
 * Read a value the server put in the page with `IInitialState`.
 *
 * Nextcloud 36 writes every value into one `<script id="initial-state">` and copies them
 * into `window._nc_initial_state`, keyed `#initial-state-{app}-{key}`. Older servers write
 * `<input id="initial-state-{app}-{key}" value="{base64 json}">`. The map is read first,
 * as `@nextcloud/initial-state` does, without pulling that package in.
 *
 * @param {string} key - The key the server provided it under
 * @return {?(object|Array|string|number|boolean)} The value, or null when there is none
 *   or it is malformed
 */
export function readInitialState(key) {
	const id = `initial-state-threedviewer-${key}`
	const map = typeof window !== 'undefined' ? window._nc_initial_state : undefined
	if (map instanceof Map && map.has(`#${id}`)) {
		return map.get(`#${id}`) ?? null
	}
	const el = typeof document !== 'undefined' ? document.getElementById(id) : null
	if (!el?.value) {
		return null
	}
	try {
		return JSON.parse(atob(el.value)) ?? null
	} catch (e) {
		return null
	}
}
