/**
 * A browser with WebGL turned off can't start the 3D Viewer. It says so, and what to try,
 * where it says why a model did not open.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** A browser with WebGL turned off: a canvas gives no WebGL context */
const withoutWebGL = (page: Page) => page.addInitScript(() => {
	const getContext = HTMLCanvasElement.prototype.getContext
	HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
		return /webgl/i.test(String(type)) ? null : getContext.call(this, type, ...rest)
	}
})

test('the 3D Viewer says the browser could not start 3D graphics, once', async ({ page }) => {
	await withoutWebGL(page)
	await openViewer(page, server.url, { id: 7960, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', loads: false })

	const box = page.locator('.error-display')
	await expect(box).toBeVisible({ timeout: 20000 })
	await expect(box).toContainText('This browser could not start 3D graphics.')
	await expect(box).toContainText('Turn on hardware acceleration in the browser\'s settings')
	// Trying the model again can't start the graphics
	await expect(box.getByRole('button', { name: /retry/i })).toHaveCount(0)
	await page.waitForTimeout(1000)
	await expect(page.locator('.toast.error')).toHaveCount(0)
})

test('another file, picked after that, still says it, not an error from inside the viewer', async ({ page }) => {
	await withoutWebGL(page)
	await openViewer(page, server.url, { id: 7961, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', loads: false })
	const box = page.locator('.error-display')
	await expect(box).toContainText('This browser could not start 3D graphics.', { timeout: 20000 })

	let downloads = 0
	await page.route('**/apps/threedviewer/api/file/7962*', async (route) => {
		downloads++
		await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(20) })
	})
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 7962, name: 'other.stl' }))
	await page.waitForTimeout(1500)

	await expect(box).toContainText('This browser could not start 3D graphics.')
	await expect(page.locator('.toast.error')).toHaveCount(0)
	// It could not be drawn, so it is not fetched
	expect(downloads).toBe(0)
})
