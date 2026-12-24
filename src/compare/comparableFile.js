/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Which files Compare's picker lists: every kind the viewer opens, but for splats and OpenSCAD
 * designs, which are not laid beside another model. By the file's name, as everywhere else in
 * the viewer: a file uploaded before the server learned the app's types has none of them.
 */

import { MODEL_EXTENSIONS } from '../config/viewer-config.js'
import { isSplatExtension } from '../splats/splatExtensions.js'

/**
 * @param {{type: string, basename: string}} node - A file or folder, as the picker lists it
 * @return {boolean} Whether to show it: a folder always, to look inside
 */
export function isComparable(node) {
	if (node.type === 'folder') {
		return true
	}
	const [, extension] = /\.([^.]+)$/.exec(node.basename.toLowerCase()) ?? []
	return MODEL_EXTENSIONS.includes(extension) && !isSplatExtension(extension) && extension !== 'scad'
}
