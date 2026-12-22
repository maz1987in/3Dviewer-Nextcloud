/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * LibreDWG (GPL-3.0), compiled to WebAssembly by @mlightcad/libredwg-web, which turns a DWG
 * into the DXF the app draws (dwgConverter.js). Its glue is bundled, rewritten so it needs
 * no `unsafe-eval` (scripts/libredwg-no-eval.mjs); its WASM is served from the app's
 * `libredwg/` folder, copied there by scripts/copy-decoders.mjs, which makes it start with
 * 16 MB of memory (scripts/libredwg-memory.mjs). In a worker the folder is found through the
 * web root the page sent (setAppWebRoot). Loaded only when a DWG is.
 *
 * The WASM is fetched and compiled once, and each file gets an instance of it, with memory
 * of its own that goes when the file is done.
 */
import createModule from '@mlightcad/libredwg-web/wasm/libredwg-web.js'
import { appAssetPath } from '../loaders/appAssetPath.js'
import { dwgConverter } from './dwgConverter.js'

let compiled = null

/**
 * @return {Promise<WebAssembly.Module>} LibreDWG, compiled; fetched again after a failure
 * @throws {TypeError} "Failed to fetch …" when the server doesn't give it, in the words the
 *   thumbnail worker knows a download failure by
 */
function compileLibreDwg() {
	compiled ??= (async () => {
		const url = appAssetPath('libredwg', 'libredwg-web.wasm')
		const response = await fetch(url)
		if (!response.ok) {
			throw new TypeError(`Failed to fetch ${url} (${response.status})`)
		}
		// Compiled as it downloads when served as WebAssembly, as Nextcloud serves it;
		// under another type compileStreaming refuses it, so it is compiled from its bytes
		return /^application\/wasm\b/i.test(response.headers.get('Content-Type') ?? '')
			? WebAssembly.compileStreaming(response)
			: WebAssembly.compile(await response.arrayBuffer())
	})()
	compiled.catch(() => {
		compiled = null
	})
	return compiled
}

/**
 * @return {Promise<object>} A LibreDWG module of its own
 */
async function createLibreDwg() {
	const wasm = await compileLibreDwg()
	// The glue waits for instantiateWasm's callback and has no way to hear of a failure,
	// so one is reported here
	return new Promise((resolve, reject) => {
		createModule({
			instantiateWasm: (imports, receive) => {
				WebAssembly.instantiate(wasm, imports).then((instance) => receive(instance, wasm), reject)
				return {}
			},
			// LibreDWG reports what it skips on stderr, object by object
			printErr: () => {},
		}).then(resolve, reject)
	})
}

/**
 * @param {ArrayBuffer} buffer - A DWG file
 * @return {Promise<Uint8Array>} The same drawing as DXF
 */
export const dwgToDxf = dwgConverter(createLibreDwg)
