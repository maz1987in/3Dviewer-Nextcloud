/**
 * Send to Slicer's dialog, closed while a send is still under way: what that send does
 * afterwards must not reach a dialog opened since.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

const MODEL = { id: 7191, name: 'cube.stl', body: stlCube(10) }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test('a send closed half way does not close the dialog opened after it', async ({ page }) => {
	const uploads: Buffer[] = []
	await page.route('**/apps/threedviewer/api/slicer/temp*', (route) => {
		uploads.push(route.request().postDataBuffer() ?? Buffer.alloc(0))
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, downloadUrl: 'http://127.0.0.1:9/model.3mf', fileId: 1 }) })
	})
	const { errors } = await openViewer(page, server.url, MODEL)
	const panel = page.locator('.slide-out-panel')
	const dialog = page.locator('.slicer-modal')
	await panel.locator('.section-header[aria-controls="panel-section-export"]').click()

	await panel.getByRole('button', { name: /^Send to Slicer/ }).click()
	await dialog.getByRole('button', { name: 'Open in BambuStudio' }).click()
	await expect.poll(() => uploads.length).toBe(1)
	// The slicer opens and takes the focus, as it does when it is installed
	await expect(dialog.getByText('Opening in BambuStudio...')).toBeVisible()
	await page.evaluate(() => window.dispatchEvent(new Event('blur')))
	// Closed while it is opening the slicer, and opened again at once
	await dialog.getByRole('button', { name: 'Close' }).first().click()
	await expect(dialog).toHaveCount(0)
	await panel.getByRole('button', { name: /^Send to Slicer/ }).click()
	await expect(dialog.getByRole('button', { name: 'Open in BambuStudio' })).toBeVisible()

	// The first send's end comes and goes; the dialog stays as it was opened
	await page.waitForTimeout(6000)
	await expect(dialog.getByRole('button', { name: 'Open in BambuStudio' })).toBeVisible()
	await expect(dialog.locator('.loading-state')).toHaveCount(0)
	expect(errors).toEqual([])
})
