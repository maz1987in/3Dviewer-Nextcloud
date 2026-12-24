/**
 * Dependency caching utility using IndexedDB
 * Caches MTL files, textures, and other model dependencies
 */

import { logger } from './logger.js'
import { VIEWER_CONFIG } from '../config/viewer-config.js'

// Database reference
let db = null
let isInitialized = false
let cacheEnabled = true

// Cache statistics tracking
let cacheStats = {
	hits: 0,
	misses: 0,
	lastReset: Date.now(),
}

/**
 * What each entry takes up, by key: reading the entries for it would read their bytes too,
 * all of a cache that can be 100 MB. Brought up to date by readSizes.
 *
 * @type {Map<string, {size: number, timestamp: number, expiresAt: number}>}
 */
const sizes = new Map()
let sizesBeingRead = null

/** How the keys began while entries had no version: none of those is of use any more. */
const UNVERSIONED_PREFIX = 'dep_'

/**
 * Generate cache key from file ID and filename. The version is not part of it, so that a
 * file's newer content takes the place of the older.
 * @param {number} fileId - File ID
 * @param {string} filename - Filename
 * @return {string} Cache key
 */
export function generateCacheKey(fileId, filename) {
	return `file_${fileId}_${filename.toLowerCase()}`
}

/**
 * Open IndexedDB connection
 * @return {Promise<IDBDatabase>} Database instance
 */
const openDB = () => {
	return new Promise((resolve, reject) => {
		if (!window.indexedDB) {
			reject(new Error('IndexedDB not supported'))
			return
		}

		const dbName = VIEWER_CONFIG.cache?.dbName || '3DViewerCache'
		const dbVersion = VIEWER_CONFIG.cache?.dbVersion || 1

		const request = indexedDB.open(dbName, dbVersion)

		request.onerror = () => {
			logger.error('DependencyCache', 'Failed to open database', request.error)
			reject(request.error)
		}

		request.onsuccess = () => {
			resolve(request.result)
		}

		request.onupgradeneeded = (event) => {
			const database = event.target.result

			// Create dependencies store if it doesn't exist
			if (!database.objectStoreNames.contains('dependencies')) {
				const store = database.createObjectStore('dependencies', { keyPath: 'cacheKey' })
				store.createIndex('timestamp', 'timestamp', { unique: false })
				store.createIndex('fileId', 'fileId', { unique: false })
				store.createIndex('filename', 'filename', { unique: false })
				store.createIndex('expiresAt', 'expiresAt', { unique: false })

				logger.info('DependencyCache', 'Database schema created')
			}
		}
	})
}

/**
 * Bring `sizes` up to date. Only the keys are listed each time; an entry is read once, on its
 * own, when it is first seen, such as at the first call or when another tab added it.
 *
 * @param {IDBDatabase} database - The cache's database
 * @return {Promise<Map<string, {size: number, timestamp: number, expiresAt: number}>>} The sizes
 */
function readSizes(database) {
	sizesBeingRead ??= new Promise((resolve, reject) => {
		const store = database.transaction(['dependencies'], 'readonly').objectStore('dependencies')
		const listing = store.getAllKeys()
		listing.onerror = () => reject(listing.error)
		listing.onsuccess = () => {
			const keys = new Set(listing.result)
			for (const key of sizes.keys()) {
				if (!keys.has(key)) {
					sizes.delete(key)
				}
			}
			const unread = [...keys].filter((key) => !sizes.has(key))
			// One at a time, so the bytes of only one are held at once
			const readNext = () => {
				const key = unread.pop()
				if (key === undefined) {
					resolve(sizes)
					return
				}
				const request = store.get(key)
				request.onerror = () => reject(request.error)
				request.onsuccess = () => {
					if (request.result) {
						const { size = 0, timestamp = 0, expiresAt } = request.result
						sizes.set(key, { size, timestamp, expiresAt })
					}
					readNext()
				}
			}
			readNext()
		}
	}).finally(() => {
		sizesBeingRead = null
	})
	return sizesBeingRead
}

/**
 * @param {Map<string, {size: number}>} held - What readSizes gave
 * @return {number} Their total, in MB
 */
const totalMB = (held) => [...held.values()].reduce((sum, { size }) => sum + size, 0) / (1024 * 1024)

/**
 * Initialize cache system
 * @return {Promise<boolean>} Success status
 */
export async function initCache() {
	if (isInitialized) {
		return true
	}

	try {
		// Check if caching is enabled in config
		if (VIEWER_CONFIG.cache?.enabled === false) {
			logger.info('DependencyCache', 'Caching disabled in config')
			cacheEnabled = false
			return false
		}

		// Check IndexedDB support
		if (!window.indexedDB) {
			logger.warn('DependencyCache', 'IndexedDB not supported, caching disabled')
			cacheEnabled = false
			return false
		}

		db = await openDB()
		isInitialized = true

		logger.info('DependencyCache', 'Cache initialized successfully')

		// Auto-cleanup expired entries if enabled
		if (VIEWER_CONFIG.cache?.autoCleanup !== false) {
			await clearExpired()
		}

		return true
	} catch (error) {
		logger.error('DependencyCache', 'Failed to initialize cache', error)
		cacheEnabled = false
		return false
	}
}

/**
 * Get cached entry
 * @param {string} cacheKey - Cache key
 * @param {string} version - The file's version on the server now: an entry of another is of no use
 * @return {Promise<object|null>} Cached entry or null
 */
export async function getCached(cacheKey, version) {
	if (!cacheEnabled || !isInitialized) {
		return null
	}

	try {
		const database = db || await openDB()
		const tx = database.transaction(['dependencies'], 'readonly')
		const store = tx.objectStore('dependencies')
		const request = store.get(cacheKey)

		return new Promise((resolve, reject) => {
			request.onsuccess = () => {
				const entry = request.result

				if (!entry) {
					cacheStats.misses++
					resolve(null)
					return
				}

				if (entry.version !== version) {
					logger.info('DependencyCache', 'Cache entry is of another version', { cacheKey })
					cacheStats.misses++
					resolve(null)
					return
				}

				// Check if expired
				const now = Date.now()
				if (entry.expiresAt && entry.expiresAt < now) {
					logger.info('DependencyCache', 'Cache entry expired', { cacheKey })
					cacheStats.misses++
					// Remove expired entry
					removeCached(cacheKey).catch(() => {})
					resolve(null)
					return
				}

				logger.info('DependencyCache', 'Cache hit', { cacheKey, size: entry.size })
				cacheStats.hits++
				resolve({
					...entry,
					expired: false,
				})
			}

			request.onerror = () => {
				logger.warn('DependencyCache', 'Failed to get cached entry', request.error)
				resolve(null)
			}
		})
	} catch (error) {
		logger.warn('DependencyCache', 'Cache read error', error)
		return null
	}
}

/**
 * Store entry in cache
 * @param {string} cacheKey - Cache key
 * @param {object} data - Data to cache
 * @param {object} options - Cache options
 * @return {Promise<boolean>} Success status
 */
export async function setCached(cacheKey, data, options = {}) {
	if (!cacheEnabled || !isInitialized) {
		return false
	}

	try {
		const database = db || await openDB()
		const now = Date.now()
		const expirationDays = options.expirationDays || VIEWER_CONFIG.cache?.expirationDays || 7
		const expiresAt = now + (expirationDays * 24 * 60 * 60 * 1000)

		const entrySizeMB = data.size / (1024 * 1024)
		const maxFileSizeMB = VIEWER_CONFIG.cache?.maxFileSizeMB || 10

		// Skip if file is too large to prevent memory issues
		if (entrySizeMB > maxFileSizeMB) {
			logger.info('DependencyCache', 'File too large to cache, skipping', {
				filename: data.filename,
				sizeMB: entrySizeMB.toFixed(2),
				maxMB: maxFileSizeMB,
			})
			return false
		}

		const entry = {
			cacheKey,
			fileId: data.fileId,
			filename: data.filename,
			data: data.data,
			mimeType: data.mimeType,
			size: data.size,
			timestamp: now,
			expiresAt,
			version: data.version,
		}

		// Check cache size limit
		const currentSize = await getCacheSize()
		const maxSizeMB = VIEWER_CONFIG.cache?.maxSizeMB || 100

		if (currentSize + entrySizeMB > maxSizeMB) {
			logger.warn('DependencyCache', 'Cache size limit exceeded, evicting old entries')
			await evictOldEntries(entrySizeMB)
		}

		const tx = database.transaction(['dependencies'], 'readwrite')
		const store = tx.objectStore('dependencies')
		const request = store.put(entry)

		return new Promise((resolve) => {
			request.onsuccess = () => {
				sizes.set(cacheKey, { size: entry.size, timestamp: now, expiresAt })
				logger.info('DependencyCache', 'Cache entry stored', {
					cacheKey,
					sizeMB: entrySizeMB.toFixed(2),
				})
				resolve(true)
			}

			request.onerror = () => {
				logger.warn('DependencyCache', 'Failed to store cache entry', request.error)
				resolve(false)
			}
		})
	} catch (error) {
		logger.warn('DependencyCache', 'Cache write error', error)
		return false
	}
}

/**
 * Remove cached entry
 * @param {string} cacheKey - Cache key
 * @return {Promise<boolean>} Success status
 */
export async function removeCached(cacheKey) {
	if (!cacheEnabled || !isInitialized) {
		return false
	}

	try {
		const database = db || await openDB()
		const tx = database.transaction(['dependencies'], 'readwrite')
		const store = tx.objectStore('dependencies')
		const request = store.delete(cacheKey)

		return new Promise((resolve) => {
			request.onsuccess = () => {
				logger.info('DependencyCache', 'Cache entry removed', { cacheKey })
				resolve(true)
			}

			request.onerror = () => {
				logger.warn('DependencyCache', 'Failed to remove cache entry', request.error)
				resolve(false)
			}
		})
	} catch (error) {
		logger.warn('DependencyCache', 'Cache remove error', error)
		return false
	}
}

/**
 * Clear expired cache entries, and those kept before entries had a version
 * @return {Promise<number>} Number of expired entries removed
 */
export async function clearExpired() {
	if (!cacheEnabled || !isInitialized) {
		return 0
	}

	try {
		const database = db || await openDB()
		const now = Date.now()
		const tx = database.transaction(['dependencies'], 'readwrite')
		const store = tx.objectStore('dependencies')
		// Told by their keys, so that none has to be read to find out
		store.delete(window.IDBKeyRange.bound(UNVERSIONED_PREFIX, `${UNVERSIONED_PREFIX}\uffff`))
		const index = store.index('expiresAt')
		// Only those already expired: a cursor over the rest would read all their bytes
		const request = index.openCursor(window.IDBKeyRange.upperBound(now, true))

		let removedCount = 0

		return new Promise((resolve) => {
			request.onsuccess = (event) => {
				const cursor = event.target.result
				if (cursor) {
					cursor.delete()
					removedCount++
					cursor.continue()
				} else {
					logger.info('DependencyCache', 'Expired entries cleared', { count: removedCount })
					resolve(removedCount)
				}
			}

			request.onerror = () => {
				logger.warn('DependencyCache', 'Failed to clear expired entries', request.error)
				resolve(0)
			}
		})
	} catch (error) {
		logger.warn('DependencyCache', 'Clear expired error', error)
		return 0
	}
}

/**
 * Clear all cache entries
 * @return {Promise<boolean>} Success status
 */
export async function clearAll() {
	if (!isInitialized) {
		return false
	}

	try {
		const database = db || await openDB()
		const tx = database.transaction(['dependencies'], 'readwrite')
		const store = tx.objectStore('dependencies')
		const request = store.clear()

		return new Promise((resolve) => {
			request.onsuccess = () => {
				logger.info('DependencyCache', 'All cache entries cleared')
				// Reset statistics when cache is cleared
				resetCacheStats()
				resolve(true)
			}

			request.onerror = () => {
				logger.warn('DependencyCache', 'Failed to clear cache', request.error)
				resolve(false)
			}
		})
	} catch (error) {
		logger.error('DependencyCache', 'Clear all error', error)
		return false
	}
}

/**
 * Get total cache size in MB
 * @return {Promise<number>} Cache size in MB
 */
export async function getCacheSize() {
	if (!cacheEnabled || !isInitialized) {
		return 0
	}

	try {
		const database = db || await openDB()
		return totalMB(await readSizes(database))
	} catch (error) {
		logger.warn('DependencyCache', 'Get cache size error', error)
		return 0
	}
}

/**
 * Get cache statistics
 * @return {Promise<object>} Cache statistics
 */
export async function getCacheStats() {
	if (!cacheEnabled || !isInitialized) {
		return {
			enabled: false,
			count: 0,
			sizeMB: 0,
			hits: cacheStats.hits,
			misses: cacheStats.misses,
			hitRate: 0,
		}
	}

	try {
		const database = db || await openDB()
		const held = await readSizes(database)
		const now = Date.now()

		// Calculate hit rate
		const totalRequests = cacheStats.hits + cacheStats.misses
		const hitRate = totalRequests > 0
			? (cacheStats.hits / totalRequests * 100).toFixed(1)
			: 0

		return {
			enabled: true,
			count: held.size,
			sizeMB: totalMB(held),
			expiredCount: [...held.values()].filter(({ expiresAt }) => expiresAt < now).length,
			hits: cacheStats.hits,
			misses: cacheStats.misses,
			hitRate: parseFloat(hitRate),
			lastReset: cacheStats.lastReset,
		}
	} catch (error) {
		logger.warn('DependencyCache', 'Get cache stats error', error)
		return {
			enabled: false,
			count: 0,
			sizeMB: 0,
			hits: cacheStats.hits,
			misses: cacheStats.misses,
			hitRate: 0,
		}
	}
}

/**
 * Reset cache statistics
 */
export function resetCacheStats() {
	cacheStats = {
		hits: 0,
		misses: 0,
		lastReset: Date.now(),
	}
	logger.info('DependencyCache', 'Cache statistics reset')
}

/**
 * Evict old entries to make room for new ones (LRU)
 * @param {number} requiredSizeMB - Required space in MB
 * @return {Promise<void>}
 */
async function evictOldEntries(requiredSizeMB) {
	try {
		const database = db || await openDB()
		// Oldest first, until there is enough space
		const oldest = [...await readSizes(database)].sort(([, a], [, b]) => a.timestamp - b.timestamp)
		const store = database.transaction(['dependencies'], 'readwrite').objectStore('dependencies')
		let freedSpace = 0
		for (const [key, { size }] of oldest) {
			if (freedSpace >= requiredSizeMB * 1024 * 1024) {
				break
			}
			store.delete(key)
			freedSpace += size
		}

		logger.info('DependencyCache', 'Evicted old entries', {
			freedMB: (freedSpace / (1024 * 1024)).toFixed(2),
		})
	} catch (error) {
		logger.warn('DependencyCache', 'Eviction error', error)
	}
}

/**
 * Check if cache is available and enabled
 * @return {boolean} Cache availability
 */
export function isCacheAvailable() {
	return cacheEnabled && isInitialized
}

/**
 * Disable caching (for fallback scenarios)
 */
export function disableCache() {
	cacheEnabled = false
	logger.info('DependencyCache', 'Caching disabled')
}

/**
 * Re-evaluate enabled state from VIEWER_CONFIG.
 * Call after user settings have been merged into VIEWER_CONFIG.
 */
export function applyCacheConfig() {
	if (VIEWER_CONFIG.cache?.enabled === false) {
		cacheEnabled = false
		logger.info('DependencyCache', 'Caching disabled by user settings')
	} else if (!cacheEnabled && isInitialized) {
		cacheEnabled = true
		logger.info('DependencyCache', 'Caching re-enabled by user settings')
	}
}
