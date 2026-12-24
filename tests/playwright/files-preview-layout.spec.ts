/**
 * The preview in Files reaches the bottom of the window, below the room Nextcloud's Viewer
 * gives a file, and the Viewer's white arrows can be seen on it.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, stlCube } from './helpers/viewerServer'
import { fileOf, openInFilesViewer, showFile } from './helpers/filesViewerHost'

const FILES = [
	{ id: 9901, name: 'one.stl', body: stlCube(10) },
	{ id: 9902, name: 'two.stl', body: stlCube(20) },
]

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** Where a file's picture is in the window, and the shape it is drawn in */
const picture = (page: Page, id: number) => fileOf(page, id).locator('canvas').evaluate((element) => {
	const canvas = element as HTMLCanvasElement
	const { left, right, top, bottom } = canvas.getBoundingClientRect()
	return { left, right, top, bottom, shape: Math.round(canvas.width / canvas.height * 100) / 100 }
})

test('the picture reaches from the title bar to the bottom of the window, for each file paged to', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 800 })
	await openInFilesViewer(page, server.url, FILES)
	await expect(fileOf(page, 9901).locator('.viewer-bottom-actions')).toBeVisible()
	await expect.poll(() => picture(page, 9901)).toEqual({ left: 0, right: 1200, top: 50, bottom: 800, shape: 1.6 })

	await showFile(page, 9902)
	await expect(fileOf(page, 9902).locator('.viewer-bottom-actions')).toBeVisible()
	await expect.poll(() => picture(page, 9902)).toEqual({ left: 0, right: 1200, top: 50, bottom: 800, shape: 1.6 })

	await page.setViewportSize({ width: 400, height: 800 })
	await expect.poll(() => picture(page, 9902)).toEqual({ left: 0, right: 400, top: 50, bottom: 800, shape: 0.53 })
	// None of it can be scrolled out of sight
	expect(await page.locator('.modal-container__content').evaluate((box) => box.scrollHeight - box.clientHeight)).toBe(0)
})

test('the arrows have a dark disc behind them on a model, and on nothing else', async ({ page }) => {
	await openInFilesViewer(page, server.url, FILES)
	await expect(fileOf(page, 9901).locator('.viewer-bottom-actions')).toBeVisible()
	const discs = () => page.locator('.modal-wrapper > button .button-vue__icon').evaluateAll((icons) => icons.map((icon) => {
		const { backgroundColor, borderRadius } = getComputedStyle(icon)
		return `${backgroundColor} ${borderRadius}`
	}))
	expect(await discs()).toEqual(['rgba(0, 0, 0, 0.55) 50%', 'rgba(0, 0, 0, 0.55) 50%'])

	// A photo is shown, and the model beside it only waits
	await page.evaluate(() => document.querySelectorAll('.viewer__file').forEach((file) => file.classList.remove('viewer__file--active')))
	expect(await discs()).toEqual(['rgba(0, 0, 0, 0) 0px', 'rgba(0, 0, 0, 0) 0px'])
})
