/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * A DWG turned into DXF by LibreDWG (libredwg.js loads it), so that it is drawn as a DXF
 * is. This file imports nothing, so a test can run it with the real module in Node.
 *
 * LibreDWG answers with bit flags (include/dwg.h): those below 128 say what it skipped,
 * such as a wrong checksum or an object it doesn't know, and it still writes the rest;
 * from 128 on, the file couldn't be read.
 */

const CRITICAL = 128
const OUT_OF_MEMORY = 8192
const INPUT = '/tdv-in.dwg'
const OUTPUT = '/tdv-out.dxf'

/**
 * @param {function(): Promise<object>} create - Makes LibreDWG's module
 * @return {function(ArrayBuffer): Promise<Uint8Array>} Turns a DWG into DXF, with one module
 *   for every file; one that threw while converting (an abort leaves it broken) or failed to
 *   load is made again for the next
 */
export function dwgConverter(create) {
	let modulePromise = null
	return async (buffer) => {
		modulePromise ??= create()
		let module
		try {
			module = await modulePromise
		} catch (error) {
			modulePromise = null
			throw error
		}
		const { FS } = module
		try {
			FS.writeFile(INPUT, new Uint8Array(buffer))
			const code = module.dwg_write_dxf(INPUT, OUTPUT)
			if (code & OUT_OF_MEMORY) {
				throw new Error(`LibreDWG ran out of memory (error ${code})`)
			}
			if (code >= CRITICAL) {
				throw new Error(`LibreDWG couldn't read it (error ${code})`)
			}
			if (!FS.analyzePath(OUTPUT, false).exists) {
				throw new Error(`LibreDWG wrote no DXF (error ${code})`)
			}
			return FS.readFile(OUTPUT)
		} catch (error) {
			if (!/^LibreDWG /.test(error?.message ?? '')) {
				// Thrown from inside the module, not by the checks above
				modulePromise = null
			}
			throw error
		} finally {
			for (const name of [INPUT, OUTPUT]) {
				try {
					if (FS.analyzePath(name, false).exists) {
						FS.unlink(name)
					}
				} catch {
					// A module that aborted may not answer; it is dropped above
				}
			}
		}
	}
}
