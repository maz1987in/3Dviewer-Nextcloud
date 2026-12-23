/**
 * As much of IndexedDB as src/utils/dependencyCache.js uses, over a Map: one store, whose
 * entries are keyed by their `cacheKey`.
 *
 * @param {Map<string, object>} entries - The store's entries, for the test to look at
 * @return {{open: function(): object}} The `indexedDB` to put on the window
 */
export function fakeIndexedDB(entries) {
	const request = (result) => {
		const made = { result }
		Promise.resolve().then(() => made.onsuccess?.({ target: made }))
		return made
	}
	const cursorOver = (keys) => {
		const made = {}
		const step = () => Promise.resolve().then(() => {
			const key = keys.shift()
			made.result = key === undefined
				? null
				: { value: entries.get(key), delete: () => entries.delete(key), continue: step }
			made.onsuccess?.({ target: made })
		})
		step()
		return made
	}
	const store = {
		get: (key) => request(entries.get(key)),
		put: (entry) => request(void entries.set(entry.cacheKey, entry)),
		delete: (key) => request(void entries.delete(key)),
		clear: () => request(void entries.clear()),
		getAll: () => request([...entries.values()]),
		index: () => ({ openCursor: () => cursorOver([...entries.keys()]) }),
	}
	const database = { transaction: () => ({ objectStore: () => store }) }
	return { open: () => request(database) }
}
