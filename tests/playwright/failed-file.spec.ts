/**
 * A file that cannot be shown leaves an empty scene and says so. The demo scene used to be
 * drawn in its place under the file's own name, announced as loaded, with the error box over
 * the buttons.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const APP = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'
const BROKEN = { id: 6301, name: 'house.stl', body: 'not a model' }

for (const [size, viewport] of [['a desktop', { width: 1280, height: 800 }], ['a phone', { width: 390, height: 844 }]] as const) {
	test(`a broken file shows its error and nothing else on ${size}`, async ({ page }) => {
		await page.setViewportSize(viewport)
		const toasts: string[] = []
		await page.exposeFunction('sawToast', (text: string) => { toasts.push(text) })
		await page.addInitScript(() => {
			new MutationObserver(() => document.querySelectorAll('.toast').forEach((toast) => (window as any).sawToast(toast.textContent)))
				.observe(document, { childList: true, subtree: true })
		})
		await openViewer(page, server.url, BROKEN, { user: 'alice', loads: false })
		const box = page.locator('.error-display')
		await expect(box).toBeVisible({ timeout: 20000 })
		await page.waitForTimeout(500)

		expect(toasts.filter((text) => /Model loaded|Demo/.test(text))).toEqual([])
		expect(await page.evaluate(`!!${APP}.$refs.viewer.modelRoot`)).toBe(false)
		expect(await page.evaluate(`${APP}.modelLoaded`)).toBe(false)

		// The bar stays in reach
		const covered = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.minimal-top-bar button')]
			.filter((button) => button.offsetParent)
			.filter((button) => {
				const { x, y, width, height } = button.getBoundingClientRect()
				return !!document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.error-display')
			}).map((button) => button.getAttribute('aria-label')))
		expect(covered).toEqual([])
	})
}

test('Retry opens the file once it can be, and the tools that need a model wait for it', async ({ page }) => {
	let status = 500
	const { errors } = await openViewer(page, server.url, { id: 6302, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', loads: false, fileStatus: () => status })
	await expect(page.locator('.error-display')).toBeVisible({ timeout: 20000 })
	await page.keyboard.press('f')
	await page.keyboard.press('r')
	status = 200
	await page.locator('.error-display').getByRole('button', { name: 'Retry' }).click()
	await expect.poll(() => page.evaluate(`!!${APP}.$refs.viewer.modelRoot && ${APP}.modelLoaded`)).toBe(true)
	await expect(page.locator('.error-display')).toBeHidden()
	expect(errors).toEqual([])
})

test('the demo scene shown with no file open is not announced as a model', async ({ page }) => {
	await openViewer(page, server.url, BROKEN, { user: 'alice', noFile: true, loads: false })
	await expect.poll(() => page.evaluate(`!!window.__THREEDVIEWER_APP?.$ && !!${APP}.$refs.viewer?.modelRoot && ${APP}.modelLoaded`), { timeout: 20000 }).toBe(true)
	await page.waitForTimeout(300)
	expect(await page.locator('.toast').allTextContents()).toEqual([])
})
