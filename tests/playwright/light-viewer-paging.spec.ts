/**
 * Paging through a folder in the Viewer app of Nextcloud 31-35, which keeps the components
 * of the files beside the one shown: a model left while it loads opens when the reader comes
 * back, and one out of sight neither downloads nor draws.
 */
import { test, expect } from '@playwright/test'
import { drawsOf, fileOf, openInFilesViewer, showFile } from './helpers/filesViewerHost'
import { startServer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const held = () => {
	let release = () => {}
	const gate = new Promise<void>((resolve) => { release = resolve })
	return { gate, release: () => release() }
}
const cube = (id: number, gate?: Promise<void>) => ({ id, name: `cube-${id}.stl`, body: stlCube(10), gate })

for (const [when, whileAway] of [['still downloads', false], ['would have finished meanwhile', true]] as const) {
	test(`a model left while it loads opens on coming back, when its download ${when}`, async ({ page }) => {
		const download = held()
		const first = fileOf(page, 1)
		const asked = page.waitForRequest(/\/api\/file\/1$/)
		await openInFilesViewer(page, server.url, [cube(1, download.gate), cube(2)])
		await asked

		await showFile(page, 2)
		await expect(fileOf(page, 2).locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
		if (whileAway) {
			download.release()
			await page.waitForTimeout(500)
		}
		await showFile(page, 1)
		download.release()

		await expect(first.locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
		await expect(first.locator('.threedviewer-error')).toHaveCount(0)
		await expect(first.locator('.threedviewer-progress')).toHaveCount(0)
		await expect.poll(() => drawsOf(page, 1)).toBeGreaterThan(0)
		// One picture, of the model: the canvas is under the buttons, not over them
		await expect(first.locator('canvas')).toHaveCount(1)
	})
}

test('leaving a file at once, before the viewer is up, does not keep it from opening', async ({ page }) => {
	await openInFilesViewer(page, server.url, [cube(1), cube(2)])
	await showFile(page, 2)
	await showFile(page, 1)
	await showFile(page, 2)
	await showFile(page, 1)

	await expect(fileOf(page, 1).locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
	await expect(fileOf(page, 1).locator('.threedviewer-error')).toHaveCount(0)
})

test('a model out of sight is not drawn, and is again on coming back', async ({ page }) => {
	await openInFilesViewer(page, server.url, [cube(1), cube(2)])
	await expect(fileOf(page, 1).locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
	await showFile(page, 2)
	await expect(fileOf(page, 2).locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })

	await drawsOf(page, 1)
	await page.waitForTimeout(1000)
	expect(await drawsOf(page, 1)).toBe(0)
	await expect.poll(() => drawsOf(page, 2)).toBeGreaterThan(0)

	// The window changed while it was away: it comes back at the size there is now
	await page.setViewportSize({ width: 900, height: 600 })
	await showFile(page, 1)
	await expect.poll(() => drawsOf(page, 1)).toBeGreaterThan(0)
	await expect.poll(() => fileOf(page, 1).locator('canvas').evaluate((canvas) => [canvas.clientWidth, canvas.clientHeight])).toEqual([900, 600])
	await expect(fileOf(page, 1).locator('.viewer-bottom-actions')).toBeVisible()
})

// An OBJ names other files, and is downloaded by another route in the code than an STL
for (const name of ['cube.stl', 'cube.obj']) test(`the download of a file moved past is given up (${name})`, async ({ page }) => {
	const download = held()
	const given: string[] = []
	page.on('requestfailed', (request) => given.push(new URL(request.url()).pathname))
	const asked = page.waitForRequest(/\/api\/file\/1$/)
	await openInFilesViewer(page, server.url, [{ ...cube(1, download.gate), name }, cube(2)])
	await asked
	await showFile(page, 2)

	await expect.poll(() => given).toContainEqual(expect.stringMatching(/\/api\/file\/1$/))
	// Not a model that could not be opened: nothing says so on coming back
	await expect(fileOf(page, 1).locator('.threedviewer-error')).toHaveCount(0)
	download.release()
})
