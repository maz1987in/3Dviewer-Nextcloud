/**
 * The notes routes, signed in and on a public link.
 *
 * `@nextcloud/axios` attaches the request token, which every signed-in notes route
 * requires — the read as well, because it runs the migration of private annotations.
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { getRequestToken } from '@nextcloud/auth'
import axios from '@nextcloud/axios'
import { generateOcsUrl, generateUrl } from '@nextcloud/router'

/**
 * @param {object} options - API configuration
 * @param {number|string} options.fileId - the model's file id
 * @param {?string} [options.shareToken] - set on a public share page
 * @return {object} the API client
 */
export function createNotesApi({ fileId, shareToken = null }) {
	const base = generateUrl('/apps/threedviewer/api/notes/{fileId}', { fileId })
	const readOnly = shareToken !== null
	let reviewApi = null

	const refuseOnPublicLink = () => {
		if (readOnly) {
			throw new Error('Notes are read-only on a public link')
		}
	}

	return {
		readOnly,

		async list() {
			if (readOnly) {
				const url = generateOcsUrl('apps/threedviewer/public/notes/{token}/{fileId}', { token: shareToken, fileId })
				const { data } = await axios.get(url, { headers: { 'OCS-APIRequest': 'true' } })
				return { canEdit: false, notes: Array.isArray(data?.notes) ? data.notes : [], private: [] }
			}
			const { data } = await axios.get(base)
			return {
				canEdit: data?.canEdit === true,
				notes: Array.isArray(data?.notes) ? data.notes : [],
				private: Array.isArray(data?.private) ? data.private : [],
			}
		},

		async create(type, payload) {
			refuseOnPublicLink()
			const { data } = await axios.post(base, { type, payload })
			return data
		},

		/**
		 * @param {number} noteId - the note
		 * @param {object} payload - its place and text
		 * @param {object} [options] - options
		 * @param {string} [options.baseText] - the text the edit started from: the server
		 *   refuses one from another text than the note has (409, with the note as it is)
		 * @param {boolean} [options.leaving] - the page is closing: the browser drops what
		 *   axios has under way then, and finishes a request marked to be kept alive
		 * @return {Promise<object>} the note as saved
		 */
		async update(noteId, payload, { baseText, leaving = false } = {}) {
			refuseOnPublicLink()
			if (leaving) {
				const response = await fetch(`${base}/${noteId}`, {
					method: 'PATCH',
					keepalive: true,
					headers: { 'Content-Type': 'application/json', requesttoken: getRequestToken() ?? '' },
					body: JSON.stringify({ payload, baseText }),
				})
				const data = await response.json().catch(() => null)
				if (!response.ok) {
					throw Object.assign(new Error(`Request failed with status code ${response.status}`), { response: { status: response.status, data } })
				}
				return data
			}
			const { data } = await axios.patch(`${base}/${noteId}`, { payload, baseText })
			return data
		},

		async remove(noteId) {
			refuseOnPublicLink()
			await axios.delete(`${base}/${noteId}`)
		},

		/**
		 * The routes of note review — state, replies, people to mention. Loaded the first time
		 * one is needed: reading a model's notes needs none of it.
		 *
		 * @return {Promise<object>} the review API client, from notesReviewApi.js
		 */
		review() {
			reviewApi ??= import('./notesReviewApi.js').then((module) => module.createReviewApi(base, readOnly))
			return reviewApi
		},
	}
}
