/**
 * A screenshot is named after the model, not after the folders it is in: the browser
 * turns a "/" in a download's name into "_", so "Models/Sub/bracket.stl" gave
 * "Models_Sub_bracket-screenshot-….png", and the toast named a folder it was not in.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test('a screenshot of a model opened from a folder is named after the model', async ({ page }) => {
	await openViewer(page, server.url, { id: 7970, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', openPanel: false })

	// As the app's own file browser opens one: by its path below the user's folder
	const modelId = () => page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer?.modelRoot?.uuid ?? null)
	const first = await modelId()
	await page.route('**/apps/threedviewer/api/file/7971*', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(20) }))
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 7971, name: 'bracket.stl', path: 'Models/Sub/bracket.stl' }))
	// The bracket in place of the cube
	await expect.poll(async () => { const id = await modelId(); return id !== null && id !== first }, { timeout: 20000 }).toBe(true)

	const download = page.waitForEvent('download')
	await page.getByRole('button', { name: 'Take screenshot' }).first().click()

	expect((await download).suggestedFilename()).toMatch(/^bracket-screenshot-[\dT-]+\.png$/)
	await expect(page.getByText(/Screenshot saved as bracket-screenshot-/)).toBeVisible()
})
