/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * Finds a mesh's edges off the page's thread, one mesh a message, in the order asked.
 *
 * In:  { positions, index, faceOf }, as featureEdges takes them
 * Out: { lines }, or { message } when it failed
 */

import { featureEdges } from './featureEdges.js'

self.onmessage = ({ data }) => {
	try {
		const lines = featureEdges(data)
		self.postMessage({ lines }, [lines.buffer])
	} catch (error) {
		self.postMessage({ message: String(error?.message ?? error) })
	}
}
