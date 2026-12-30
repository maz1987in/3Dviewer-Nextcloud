#!/usr/bin/env node
/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Packs an OpenSCAD library for the app: `node scripts/pack-scad-library.mjs <zip> <zip to write>`.
 *
 * Its designs lose their comments, which OpenSCAD does not read in a library. BOSL2 has its
 * whole manual in them, more than half of its size. A comment that names a source, an author
 * or a licence stays, and every line stays where it was, since OpenSCAD's messages name lines. Other files, such as the licence, are packed as they are.
 */

import fs from 'node:fs'
import { packLibrary } from './scad-library-lib.mjs'

const [, , from, to] = process.argv
const zip = new Uint8Array(fs.readFileSync(from))
const packed = packLibrary(zip)
fs.writeFileSync(to, packed)
console.log(`${to}: ${(packed.length / 1024).toFixed(0)} KB, was ${(zip.length / 1024).toFixed(0)} KB`)
