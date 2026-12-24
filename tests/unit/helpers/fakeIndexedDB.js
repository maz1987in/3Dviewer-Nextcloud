/**
 * As much of IndexedDB as src/utils/dependencyCache.js uses, over a Map: one store, whose
 * entries are keyed by their `cacheKey`. Every entry handed out, with its bytes, is counted.
 *
 * @param {Map<string, object>} entries - The store's entries, for the test to look at
 * @return {{reads: {values: number}, open: function(): object}} The `indexedDB` to put on the window
 */
export function fakeIndexedDB(entries) {
	const reads = { values: 0 }
	const request = (answer) => {
		const made = {}
		Promise.resolve().then(() => {
			made.result = answer()
			made.onsuccess?.({ target: made })
		})
		return made
	}
	const read = (entry) => {
		if (entry) {
			reads.values++
		}
		return entry
	}
	const cursorOver = (rows) => {
		const made = {}
		const step = () => Promise.resolve().then(() => {
			const entry = read(rows.shift())
			made.result = entry
				? { value: entry, delete: () => entries.delete(entry.cacheKey), continue: step }
				: null
			made.onsuccess?.({ target: made })
		})
		step()
		return made
	}
	const store = {
		get: (key) => request(() => read(entries.get(key))),
		getAllKeys: () => request(() => [...entries.keys()]),
		put: (entry) => request(() => void entries.set(entry.cacheKey, entry)),
		delete: (which) => request(() => [...entries.keys()]
			.filter((key) => (which instanceof FakeKeyRange ? which.includes(key) : key === which))
			.forEach((key) => entries.delete(key))),
		clear: () => request(() => entries.clear()),
		index: (name) => ({
			openCursor: (range) => cursorOver([...entries.values()]
				.filter((entry) => !range || range.includes(entry[name]))
				.sort((a, b) => a[name] - b[name])),
		}),
	}
	const database = { transaction: () => ({ objectStore: () => store }) }
	return { reads, open: () => request(() => database) }
}

/** The `IDBKeyRange` to put on the window, as far as the cache uses it */
export class FakeKeyRange {

	constructor(includes) {
		this.includes = includes
	}

	static bound(lower, upper) {
		return new FakeKeyRange((key) => key >= lower && key <= upper)
	}

	static upperBound(upper, open = false) {
		return new FakeKeyRange((key) => (open ? key < upper : key <= upper))
	}

}
