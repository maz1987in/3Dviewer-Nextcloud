/**
 * Build-time rewrite that lets LibreDWG's runtime (DWG drawings, src/drawings/libredwg.js)
 * run without `unsafe-eval`.
 *
 * `@mlightcad/libredwg-web`'s glue is an emscripten/embind build with the default
 * `DYNAMIC_EXECUTION=1`, like rhino3dm's: it writes the caller of every bound function as
 * source text and compiles it with `new Function`, which Nextcloud's Content Security Policy
 * forbids. It comes from the same emscripten, so the same replacements apply
 * (rhino3dm-no-eval.mjs). The glue is bundled, so the rewrite is applied as Vite bundles it,
 * in the page's build and the thumbnail worker's, as occt-no-eval.mjs does for OCCT.
 */
import { stripDynamicExecution as rewrite } from './rhino3dm-no-eval.mjs'

/**
 * @param {string} code - Source of `@mlightcad/libredwg-web/wasm/libredwg-web.js`
 * @return {string} The same glue, free of code compiled from text
 * @throws {Error} When a site is missing, or one survives the rewrite
 */
export function stripDynamicExecution(code) {
	try {
		return rewrite(code)
	} catch (error) {
		throw new Error(`libredwg-no-eval: the LibreDWG glue isn't what this rewrite expects (${error.message.replace(/^rhino3dm-no-eval: /, '')}). Update scripts/libredwg-no-eval.mjs against the new glue, or DWG drawings fail under Nextcloud's CSP.`, { cause: error })
	}
}

/**
 * Vite plugin applying {@link stripDynamicExecution} to the glue as it is bundled.
 *
 * @param {object} [options] - Options
 * @param {?RegExp} [options.exemptEntry] - A build of a module matching this has no glue to
 *   rewrite: the workers that bundle no DWG loader
 * @return {import('vite').Plugin}
 */
export function libredwgNoEval({ exemptEntry = null } = {}) {
	let applied = false
	let exempt = false
	return {
		name: 'threedviewer:libredwg-no-eval',
		enforce: 'pre',
		buildStart() {
			applied = false
			exempt = false
		},
		// A rewrite that silently stops matching ships the bug it exists to prevent
		buildEnd(error) {
			if (!error && !applied && !exempt) {
				throw new Error('libredwg-no-eval: the LibreDWG glue was never seen during the build, so it was not rewritten.')
			}
		},
		transform(code, id) {
			if (exemptEntry?.test(id)) {
				exempt = true
			}
			if (!/[\\/]@mlightcad[\\/]libredwg-web[\\/]wasm[\\/]libredwg-web\.js$/.test(id)) {
				return null
			}
			applied = true
			return { code: stripDynamicExecution(code), map: null }
		},
	}
}
