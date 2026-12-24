/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Tells which files the Files app has in a new version. A file replaced in the open folder,
 * by an upload over it or by a sync client, keeps its id and its row, so the rows alone do
 * not show it.
 *
 * An upload is announced as `files:node:created` even when it replaced a file. A list that
 * was fetched again, on returning to a folder say, is only announced as a whole.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { subscribe } from '@nextcloud/event-bus'

/**
 * @param {string} etag - An ETag as the server or WebDAV gives it
 * @return {string} It without the quotes WebDAV puts around it
 */
export function bareEtag(etag) {
	return String(etag ?? '').replace(/&quot;|"/g, '')
}

/**
 * Report each file whose version was not seen before, for the rest of the page's life.
 * Most events change something else about a file (a favourite, a tag, a share) or repeat
 * the list as it is, and are not reported.
 *
 * @param {(versions: Map<number, string>, names: Set<string>) => void} onVersions - Given the
 *   current ETag, without quotes, by file id, and the files' names
 */
export function watchFileVersions(onVersions) {
	/** @type {Map<number, string>} */
	const seen = new Map()

	const look = (nodes) => {
		const versions = new Map()
		const names = new Set()
		for (const node of nodes) {
			const id = Number(node?.fileid ?? node?.id)
			const etag = bareEtag(node?.attributes?.etag ?? node?.attributes?.getetag)
			if (id > 0 && etag !== '' && seen.get(id) !== etag) {
				seen.set(id, etag)
				versions.set(id, etag)
				names.add(String(node.basename ?? ''))
			}
		}
		if (versions.size > 0) {
			onVersions(versions, names)
		}
	}

	subscribe('files:node:created', (node) => look([node]))
	subscribe('files:node:updated', (node) => look([node]))
	subscribe('files:list:updated', (list) => look(list?.contents ?? []))
}
