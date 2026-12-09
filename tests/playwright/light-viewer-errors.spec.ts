/**
 * The light viewer, on a public link, in an embed and in Files, says why a model did not
 * open. Nextcloud's Viewer shows only "Error loading" for a viewer that reports an error,
 * and a public page used to show nothing at all.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test('a model with nothing to draw says so, and what to check', async ({ page }) => {
	// A binary STL's header and a count of no triangles
	const { errors } = await openViewer(page, server.url, { id: 7951, name: 'empty.stl', body: Buffer.alloc(84) }, { user: null, publicToken: 'tok7951', lite: true, loads: false })

	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toBeVisible({ timeout: 20000 })
	await expect(alert).toContainText('This file has no model to show.')
	await expect(alert).toContainText('No geometry was found in this STL file.')
	await expect(alert).toContainText('Check that the model was saved with its geometry')
	// Nothing to photograph, measure or link to
	await expect(page.locator('.viewer-bottom-actions')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('a model that opens shows no message', async ({ page }) => {
	const cube = Buffer.alloc(84 + 50)
	cube.writeUInt32LE(1, 80)
	// One triangle
	;[[0, 0, 0], [10, 0, 0], [0, 10, 0]].forEach((v, i) => v.forEach((c, j) => cube.writeFloatLE(c, 84 + 12 + i * 12 + j * 4)))
	await openViewer(page, server.url, { id: 7952, name: 'one.stl', body: cube }, { user: null, publicToken: 'tok7952', lite: true })

	await expect(page.locator('.threedviewer-error')).toHaveCount(0)
	await expect(page.locator('.viewer-bottom-actions')).toBeVisible()
})
