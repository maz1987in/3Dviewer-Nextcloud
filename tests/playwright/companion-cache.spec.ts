/**
 * The companion cache's figures, shown in the tools panel: read when a model has loaded and
 * when the panel opens. They used to be read every second, the whole cache with them, for as
 * long as any model was open.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const MODEL = { id: 8401, name: 'cube.stl', body: stlCube(10) }

test('a model left open reads nothing from the cache, and opening the panel shows what it holds', async ({ page }) => {
	await page.addInitScript(() => {
		(window as any).__cacheReads = 0
		for (const name of ['getAll', 'getAllKeys', 'get', 'openCursor']) {
			const read = (IDBObjectStore.prototype as any)[name]
			;(IDBObjectStore.prototype as any)[name] = function(...args: unknown[]) {
				(window as any).__cacheReads++
				return read.apply(this, args)
			}
		}
	})
	const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice', openPanel: false })
	const reads = () => page.evaluate(() => (window as any).__cacheReads)
	await page.waitForTimeout(1000)
	const before = await reads()
	await page.waitForTimeout(5000)
	expect(await reads()).toBe(before)

	// Filled meanwhile, as by another tab
	await page.evaluate(() => new Promise<void>((resolve, reject) => {
		const opening = indexedDB.open('3DViewerCache')
		opening.onerror = () => reject(opening.error)
		opening.onsuccess = () => {
			const tx = opening.result.transaction(['dependencies'], 'readwrite')
			const size = 3 * 1024 * 1024
			tx.objectStore('dependencies').put({ cacheKey: 'file_1_wood.png', fileId: 1, filename: 'wood.png', version: '1000-3145728', data: new ArrayBuffer(size), size, timestamp: Date.now(), expiresAt: Date.now() + 1e9 })
			tx.oncomplete = () => resolve()
			tx.onerror = () => reject(tx.error)
		}
	}))
	await page.click('[aria-label="Toggle tools panel"]')
	const header = page.locator('.slide-out-panel .section-header[aria-controls="panel-section-settings"]')
	if (await header.getAttribute('aria-expanded') !== 'true') {
		await header.click()
	}
	const cache = page.locator('.cache-group')
	await expect(cache).toContainText('3.0 MB')
	await expect(cache.locator('.cache-stat-value').nth(1)).toHaveText('1')

	await cache.getByRole('button', { name: 'Clear Cache' }).click()
	await expect(cache).toContainText('0.0 MB')
	expect(errors).toEqual([])
})

test('what was kept before entries had a version is dropped the next time the viewer opens', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice', openPanel: false })
	const keys = (add: string[] = []) => page.evaluate((names) => new Promise<IDBValidKey[]>((resolve, reject) => {
		const opening = indexedDB.open('3DViewerCache')
		opening.onerror = () => reject(opening.error)
		opening.onsuccess = () => {
			const store = opening.result.transaction(['dependencies'], 'readwrite').objectStore('dependencies')
			names.forEach((cacheKey) => store.put({ cacheKey, size: 1, timestamp: Date.now(), expiresAt: Date.now() + 1e9 }))
			const listing = store.getAllKeys()
			listing.onsuccess = () => { opening.result.close(); resolve(listing.result) }
		}
	}), add)
	expect(await keys(['dep_1_wood.png', 'file_2_oak.png'])).toHaveLength(2)

	await page.reload()
	await expect.poll(() => keys()).toEqual(['file_2_oak.png'])
	expect(errors).toEqual([])
})
