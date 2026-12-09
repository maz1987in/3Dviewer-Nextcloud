/**
 * A model opens by the name it has in Files. The name reaches the viewer as it is, from the
 * page, the file list or a link's query, so a % in it is a %, not the start of an escape.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

for (const [id, name] of [[7901, '100% scale.stl'], [7902, 'a%41.stl']] as const) {
	test(`a file named "${name}" opens, by that name`, async ({ page }) => {
		const { errors } = await openViewer(page, server.url, { id, name, body: stlCube(10) }, { user: 'alice', openPanel: false })

		await expect(page.locator('.error-display')).toHaveCount(0)
		// Said by its own name, not one read from it as an escape
		await expect(page.locator('.msg', { hasText: `Loaded ${name}` })).toBeVisible()
		expect(await page.evaluate(() => (window as any).__LOAD_ERROR ?? null)).toBeNull()
		expect(errors).toEqual([])
	})
}
