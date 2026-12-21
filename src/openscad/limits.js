/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The files of the app's `openscad/` folder (its README.md says where each comes from).
 * Nextcloud's rules for Apache and nginx serve an app's file only when its extension is one
 * they list, and .zip is not: the archives are named .wasm, which is.
 */

/** OpenSCAD itself. Its version is in its name, so a browser never keeps an older one. */
export const ENGINE = 'openscad-2026.12.19.wasm'

/** The fonts `text()` is drawn in. */
export const FONTS = 'fonts.zip.wasm'

/** The libraries the app brings, by the folder a design names them in. */
export const LIBRARIES = Object.freeze({ BOSL2: 'BOSL2.zip.wasm', MCAD: 'MCAD.zip.wasm' })

/** At most this many files are fetched for one design, its includes' own included. */
export const MAX_SCAD_FILES = 256
