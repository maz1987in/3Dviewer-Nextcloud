/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * LibreDWG (GPL-3.0), compiled to WebAssembly by @mlightcad/libredwg-web, which turns a DWG
 * into the DXF the app draws (dwgConverter.js). Its glue is bundled, rewritten so it needs
 * no `unsafe-eval` (scripts/libredwg-no-eval.mjs); its WASM is served from the app's
 * `libredwg/` folder, copied there by scripts/copy-decoders.mjs. In a worker the folder is
 * found through the web root the page sent (setAppWebRoot). Loaded only when a DWG is.
 */
import createModule from '@mlightcad/libredwg-web/wasm/libredwg-web.js'
import { appAssetPath } from '../loaders/appAssetPath.js'
import { dwgConverter } from './dwgConverter.js'

/**
 * @param {ArrayBuffer} buffer - A DWG file
 * @return {Promise<Uint8Array>} The same drawing as DXF
 */
export const dwgToDxf = dwgConverter(() => createModule({
	locateFile: (name) => (name.endsWith('.wasm') ? appAssetPath('libredwg', name) : name),
	// LibreDWG reports what it skips on stderr, object by object
	printErr: () => {},
}))
