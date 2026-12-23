/**
 * @jest-environment jsdom
 *
 * What the companion cache reads to say how much it holds, against a stand-in for IndexedDB
 * that counts the entries whose bytes are read: the figures are asked for after every load and
 * before every write, and a full cache is 100 MB.
 */
import { VIEWER_CONFIG } from '../../../src/config/viewer-config.js'

const MB = 1024 * 1024

/** The parts of IndexedDB the cache uses, over a Map. Every value handed out is counted. */
function fakeIndexedDb(entries = new Map()) {
	const reads = { values: 0 }
	const answer = (result) => {
		const request = {}
		setTimeout(() => { request.result = result(); request.onsuccess?.({ target: request }) }, 0)
		return request
	}
	const cursorOver = (rows, remove) => {
		const request = {}
		let i = 0
		const next = () => setTimeout(() => {
			const entry = rows[i++]
			if (entry) reads.values++
			request.result = entry
				? { value: entry, primaryKey: entry.cacheKey, delete: () => remove(entry.cacheKey), continue: next }
				: null
			request.onsuccess?.({ target: request })
		}, 0)
		next()
		return request
	}
	const store = {
		getAllKeys: () => answer(() => [...entries.keys()]),
		getAll: () => answer(() => { reads.values += entries.size; return [...entries.values()] }),
		get: (key) => answer(() => { if (entries.has(key)) reads.values++; return entries.get(key) }),
		put: (entry) => answer(() => { entries.set(entry.cacheKey, entry) }),
		delete: (key) => answer(() => { entries.delete(key) }),
		clear: () => answer(() => { entries.clear() }),
		index: (name) => ({
			openCursor: (range) => cursorOver([...entries.values()]
				.filter((entry) => !range || entry[name] < range.upper)
				.sort((a, b) => a[name] - b[name]), (key) => entries.delete(key)),
		}),
	}
	return { entries, reads, open: () => answer(() => ({ transaction: () => ({ objectStore: () => store }) })) }
}

const entry = (key, { size = MB, timestamp = 1, expiresAt = Date.now() + 1e9 } = {}) => [key, { cacheKey: key, size, timestamp, expiresAt, data: new ArrayBuffer(0) }]
const texture = (size = MB) => ({ fileId: 1, filename: 'a.png', data: new ArrayBuffer(0), mimeType: 'image/png', size })

/** The module afresh, over a cache holding these entries. */
async function cacheOver(initial = []) {
	const idb = fakeIndexedDb(new Map(initial))
	window.indexedDB = idb
	globalThis.indexedDB = idb
	window.IDBKeyRange = globalThis.IDBKeyRange = { upperBound: (upper) => ({ upper }) }
	jest.resetModules()
	const cache = require('../../../src/utils/dependencyCache.js')
	await cache.initCache()
	return { cache, idb }
}

it('says how much it holds, reading each entry once and not again', async () => {
	const { cache, idb } = await cacheOver([entry('a'), entry('b', { size: 3 * MB })])
	expect(await cache.getCacheStats()).toMatchObject({ enabled: true, count: 2, sizeMB: 4 })
	const read = idb.reads.values
	expect(read).toBeLessThanOrEqual(2)
	for (let i = 0; i < 5; i++) {
		expect(await cache.getCacheStats()).toMatchObject({ count: 2, sizeMB: 4 })
	}
	expect(idb.reads.values).toBe(read)
})

it('does not read the cache to add to it, and counts what was added, replaced and removed', async () => {
	const { cache, idb } = await cacheOver([entry('a')])
	await cache.getCacheSize()
	const read = idb.reads.values
	await cache.setCached('b', texture(2 * MB))
	expect(await cache.getCacheSize()).toBe(3)
	await cache.setCached('b', texture(5 * MB))
	expect(await cache.getCacheSize()).toBe(6)
	await cache.removeCached('a')
	expect(await cache.getCacheStats()).toMatchObject({ count: 1, sizeMB: 5 })
	expect(idb.reads.values).toBe(read)
	await cache.clearAll()
	expect(await cache.getCacheStats()).toMatchObject({ count: 0, sizeMB: 0 })
})

it('notices what another tab added and cleared, reading only the new entry', async () => {
	const { cache, idb } = await cacheOver([entry('a')])
	await cache.getCacheSize()
	const read = idb.reads.values
	idb.entries.delete('a')
	idb.entries.set(...entry('other', { size: 7 * MB }))
	expect(await cache.getCacheStats()).toMatchObject({ count: 1, sizeMB: 7 })
	expect(idb.reads.values).toBe(read + 1)
})

it('makes room in a full cache by the oldest entries, without reading them', async () => {
	const max = VIEWER_CONFIG.cache.maxSizeMB
	const { cache, idb } = await cacheOver([
		entry('new', { size: (max / 2) * MB, timestamp: 3 }),
		entry('oldest', { size: (max / 4) * MB, timestamp: 1 }),
		entry('older', { size: (max / 4) * MB, timestamp: 2 }),
	])
	await cache.getCacheSize()
	const read = idb.reads.values
	await cache.setCached('b', texture(MB))
	expect([...idb.entries.keys()].sort()).toEqual(['b', 'new', 'older'])
	expect(idb.reads.values).toBe(read)
	expect(await cache.getCacheSize()).toBe(max * 0.75 + 1)
})

it('drops expired entries as it starts, and reads no other for it', async () => {
	const { idb } = await cacheOver([entry('gone', { expiresAt: 5 }), entry('kept')])
	expect([...idb.entries.keys()]).toEqual(['kept'])
	expect(idb.reads.values).toBe(1)
})
