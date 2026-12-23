/**
 * The files Send to Slicer uploads for a slicer to fetch by link, and when each is removed.
 *
 * A slicer may be slow to start, updating, or waiting at a question ("This file is not from
 * a trusted site…") before it fetches the file, so it is there for an hour. The server
 * removes it after 24 hours whatever happens here, as when the page is closed first.
 */

// How long a file is there
export const KEEP_MS = 60 * 60 * 1000
// How long it is still there once another was sent, so that a few large ones in a row do
// not fill what the server allows for them
export const REPLACED_MS = 2 * 60 * 1000

/**
 * @param {object} options - Options
 * @param {function(number|string): void} options.remove - Removes the file with this id
 * @return {{add: function(number|string): void, keep: function(number|string): void}}
 */
export function tempFiles({ remove }) {
	// id -> { timer, at }: its removal, and when that is
	const waiting = new Map()

	const keep = (id) => {
		clearTimeout(waiting.get(id)?.timer)
		waiting.delete(id)
	}

	const removeIn = (id, ms) => {
		keep(id)
		waiting.set(id, {
			at: Date.now() + ms,
			timer: setTimeout(() => {
				waiting.delete(id)
				remove(id)
			}, ms),
		})
	}

	return {
		/**
		 * A file was sent: it is there for an hour, and those sent before it for a while yet.
		 *
		 * @param {number|string} id - Its id
		 */
		add(id) {
			for (const [earlier, { at }] of [...waiting]) {
				if (at - Date.now() > REPLACED_MS) {
					removeIn(earlier, REPLACED_MS)
				}
			}
			removeIn(id, KEEP_MS)
		},
		/**
		 * Its link was copied, for another computer or for later: only the server removes it.
		 *
		 * @param {number|string} id - Its id
		 */
		keep,
	}
}
