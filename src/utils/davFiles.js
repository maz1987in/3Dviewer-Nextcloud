/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Writing a file into the logged-in user's Nextcloud folders, through WebDAV, with
 * Nextcloud's own permission checks. Asking first whether a folder takes new files lets
 * the viewer offer "Save next to the model" only where it would work: a folder shared
 * read-only has no `C` (create) in its permissions.
 */

import axios from '@nextcloud/axios'
import { generateRemoteUrl, getRootUrl } from '@nextcloud/router'

const DAV = 'DAV:'
const OC = 'http://owncloud.org/ns'

/**
 * A path in the user's files, as a WebDAV URL.
 *
 * @param {string} userId - The logged-in user
 * @param {string} path - A path from the root of their files, e.g. `/models/cube.stl`
 * @return {string} The URL, every segment encoded
 */
export function userFilesUrl(userId, path) {
	const encoded = String(path || '/').split('/').map((segment) => encodeURIComponent(segment)).join('/')
	return `${generateRemoteUrl('dav')}/files/${encodeURIComponent(userId)}${encoded.startsWith('/') ? '' : '/'}${encoded}`
}

/**
 * A path in a public link's folder, as a WebDAV URL. Nextcloud checks the link itself: a
 * password asked for once on the share page holds for the session, and a path out of the
 * folder is refused.
 *
 * @param {string} token - The link's token
 * @param {string} path - A path from the folder the link shares, e.g. `/lib/pin.scad`
 * @return {string} The URL, every segment encoded
 */
export function publicFilesUrl(token, path) {
	const encoded = String(path || '/').split('/').map((segment) => encodeURIComponent(segment)).join('/')
	return `${window.location.origin}${getRootUrl()}/public.php/dav/files/${encodeURIComponent(token)}${encoded.startsWith('/') ? '' : '/'}${encoded}`
}

/**
 * @param {string} userId - The logged-in user
 * @param {string} path - The folder
 * @param {string} depth - '0' for the folder, '1' for what is in it
 * @param {string} props - The props to ask for, as XML
 * @return {Promise<Document>} The multistatus response
 */
async function propfind(userId, path, depth, props) {
	const response = await axios.request({
		method: 'PROPFIND',
		url: userFilesUrl(userId, path),
		headers: { Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' },
		data: `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop>${props}</d:prop></d:propfind>`,
		responseType: 'text',
	})
	return new DOMParser().parseFromString(response.data, 'application/xml')
}

/**
 * The user's permissions on a file or folder, as WebDAV letters: `R` share, `C` create.
 *
 * @param {string} userId - The logged-in user
 * @param {string} path - The file or folder
 * @return {Promise<string>} The letters; none on any error
 */
async function permissionsOf(userId, path) {
	try {
		const doc = await propfind(userId, path, '0', '<oc:permissions/>')
		return doc.getElementsByTagNameNS(OC, 'permissions')[0]?.textContent ?? ''
	} catch (error) {
		return ''
	}
}

/**
 * Whether the user may share a file, so may make the public link an embed needs.
 *
 * @param {string} userId - The logged-in user
 * @param {string} path - The file
 * @return {Promise<boolean>} True only when its permissions include share (R); false on any error
 */
export async function canShare(userId, path) {
	return (await permissionsOf(userId, path)).includes('R')
}

/**
 * Whether the user may create files in a folder.
 *
 * @param {string} userId - The logged-in user
 * @param {string} dirPath - The folder
 * @return {Promise<boolean>} True only when its permissions include create; false on any error
 */
export async function canCreateIn(userId, dirPath) {
	return (await permissionsOf(userId, dirPath)).includes('C')
}

/**
 * Whether the user may change a file.
 *
 * @param {string} userId - The logged-in user
 * @param {string} path - The file
 * @return {Promise<boolean>} True only when its permissions include write (W); false on any error
 */
export async function canWrite(userId, path) {
	return (await permissionsOf(userId, path)).includes('W')
}

/**
 * The names of what is in a folder.
 *
 * @param {string} userId - The logged-in user
 * @param {string} dirPath - The folder
 * @return {Promise<string[]>} Its entries' names, the folder itself left out
 */
export async function listNames(userId, dirPath) {
	const doc = await propfind(userId, dirPath, '1', '<d:displayname/>')
	const names = []
	for (const response of doc.getElementsByTagNameNS(DAV, 'response')) {
		const href = response.getElementsByTagNameNS(DAV, 'href')[0]?.textContent ?? ''
		// The folder's own entry ends in a slash
		if (href.endsWith('/')) {
			continue
		}
		const shown = response.getElementsByTagNameNS(DAV, 'displayname')[0]?.textContent
		names.push(shown || decodeURIComponent(href.split('/').pop()))
	}
	return names
}

/**
 * Write a new file into a folder. It never replaces one: pick a free name first
 * (listNames), and a file given that name since (another device, another tab) makes the
 * write fail with 412 instead of being overwritten.
 *
 * @param {string} userId - The logged-in user
 * @param {string} dirPath - The folder
 * @param {string} name - The file name
 * @param {Blob} blob - The content
 * @return {Promise<void>} Rejects when the server refuses it (412 for a name now taken,
 *   no space, no permission)
 */
export async function putFile(userId, dirPath, name, blob) {
	const path = `${String(dirPath || '').replace(/\/+$/, '')}/${name}`
	await axios.put(userFilesUrl(userId, path), blob, { headers: { 'Content-Type': blob.type || 'application/octet-stream', 'If-None-Match': '*' } })
}

/**
 * The first of `base.ext`, `base (2).ext`, `base (3).ext`… that no entry of the folder
 * has, letters' case aside, as Nextcloud names a copy.
 *
 * @param {string} base - The name without its extension
 * @param {string} extension - The extension, without the dot
 * @param {string[]} existingNames - What the folder holds
 * @return {string} A free name
 */
export function freeName(base, extension, existingNames) {
	const stem = String(base || '').trim() || 'model'
	const taken = new Set(existingNames.map((name) => name.toLowerCase()))
	let name = `${stem}.${extension}`
	for (let n = 2; taken.has(name.toLowerCase()); n++) {
		name = `${stem} (${n}).${extension}`
	}
	return name
}

/**
 * Write a new file into a folder under a name nothing there has. A file given that name
 * between the listing and the write (another device, another tab) makes the write fail
 * with 412, and the folder is listed again for another name; nothing is replaced.
 *
 * @param {string} userId - The logged-in user
 * @param {string} dirPath - The folder
 * @param {function(string[]): string} nameFor - Picks a free name from the folder's entries
 * @param {Blob} blob - The content
 * @param {object} [options] - Options
 * @param {number} [options.attempts] - How many names to try
 * @return {Promise<string>} The name it was saved as
 */
export async function saveNewFile(userId, dirPath, nameFor, blob, { attempts = 3 } = {}) {
	for (let attempt = 1; ; attempt++) {
		const name = nameFor(await listNames(userId, dirPath))
		try {
			await putFile(userId, dirPath, name, blob)
			return name
		} catch (error) {
			if (error?.response?.status !== 412 || attempt >= attempts) {
				throw error
			}
		}
	}
}
