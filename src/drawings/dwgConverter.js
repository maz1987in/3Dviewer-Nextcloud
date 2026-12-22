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
 *
 * Every file gets a module of its own. A module's memory only grows, and one LibreDWG
 * aborted in is broken, so one kept for the next file would hold the most any file took
 * for as long as the page is open, or fail the next file for the last one's sake. Making
 * one is cheap once its WebAssembly is compiled, which libredwg.js does once.
 */

const CRITICAL = 128
const OUT_OF_MEMORY = 8192
const INPUT = '/tdv-in.dwg'
const OUTPUT = '/tdv-out.dxf'

/**
 * @param {function(): Promise<object>} create - Makes a LibreDWG module
 * @return {function(ArrayBuffer): Promise<Uint8Array>} Turns a DWG into DXF. What it throws
 *   about the file starts with "LibreDWG"; a module that couldn't be made is thrown as it was
 */
export function dwgConverter(create) {
	return async (buffer) => {
		const module = await create()
		const { FS } = module
		try {
			let code
			try {
				FS.writeFile(INPUT, new Uint8Array(buffer))
				code = module.dwg_write_dxf(INPUT, OUTPUT)
			} catch (error) {
				// An abort inside LibreDWG, on what this file holds
				throw new Error(`LibreDWG failed on it: ${error?.message ?? error}`, { cause: error })
			}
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
		} finally {
			// The module goes with this call; this only lets go of the two files sooner
			for (const name of [INPUT, OUTPUT]) {
				try {
					if (FS.analyzePath(name, false).exists) {
						FS.unlink(name)
					}
				} catch {
					// A module that aborted may not answer
				}
			}
		}
	}
}
