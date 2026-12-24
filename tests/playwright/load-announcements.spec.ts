/**
 * What a screen reader is told while a model loads: the step it is at, not each percent of the
 * download, and when it can't be opened, why. The error box was no alert, and the demo scene
 * took the failed model's place with a "Model loaded" message.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

// A binary STL's header and a count of no triangles
const EMPTY = { id: 7981, name: 'empty.stl', body: Buffer.alloc(84) }

/** Keep every text the live regions hold, without what is hidden from a screen reader */
const recordAnnouncements = (page: Page) => page.addInitScript(() => {
	const said = new Set<string>()
	;(window as any).__said = said
	const read = () => document.querySelectorAll('[aria-live], [role="alert"], [role="status"]').forEach((region) => {
		const heard = region.cloneNode(true) as Element
		heard.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove())
		said.add(heard.textContent!.replace(/\s+/g, ' ').trim())
	})
	new MutationObserver(read).observe(document, { childList: true, subtree: true, characterData: true })
})
const announcements = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as any).__said])
const app = (page: Page, read: string) => page.evaluate(`window.__THREEDVIEWER_APP?.$.subTree.component.proxy.${read}`)

test('a download says that it is downloading, not each percent', async ({ page }) => {
	await recordAnnouncements(page)
	// The model in 40 pieces, a moment apart
	await page.addInitScript(() => {
		const original = window.fetch
		window.fetch = async (input, init) => {
			const response = await original(input, init)
			if (!/\/api\/file\/7980/.test(String((input as Request).url ?? input))) {
				return response
			}
			const bytes = new Uint8Array(await response.arrayBuffer())
			const size = Math.ceil(bytes.length / 40)
			let at = 0
			return new Response(new ReadableStream({
				async pull(controller) {
					await new Promise((resolve) => setTimeout(resolve, 30))
					controller.enqueue(bytes.slice(at, at += size))
					if (at >= bytes.length) controller.close()
				},
			}), { headers: { 'Content-Length': String(bytes.length) } })
		}
	})
	const percents = new Set<string>()
	await page.exposeFunction('__percent', (text: string) => { percents.add(text) })
	await page.addInitScript(() => new MutationObserver(() => {
		const shown = document.querySelector('.loading-percentage')?.textContent?.trim()
		if (shown) (window as any).__percent(shown)
	}).observe(document, { childList: true, subtree: true, characterData: true }))
	await openViewer(page, server.url, { id: 7980, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', openPanel: false })

	// It is still shown
	expect(percents.size).toBeGreaterThan(10)
	const said = await announcements(page)
	expect(said.some((text) => text.includes('Downloading model…'))).toBe(true)
	expect(said.filter((text) => /\d%|\d [KM]?B/.test(text))).toEqual([])
})

test('a model that can\'t be opened says why, and nothing says one was loaded', async ({ page }) => {
	await recordAnnouncements(page)
	const { errors } = await openViewer(page, server.url, EMPTY, { user: 'alice', loads: false })

	const alert = page.locator('.three-viewer').getByRole('alert')
	await expect(alert).toContainText('No geometry was found in this STL file.', { timeout: 20000 })
	await expect(page.locator('.loading')).toHaveCount(0)
	await page.waitForTimeout(500)
	expect((await announcements(page)).filter((text) => /Loaded|Demo/.test(text))).toEqual([])
	// Read once: a toast goes by itself
	expect(await page.locator('.toast').count()).toBe(0)
	expect(await app(page, 'modelLoaded')).toBe(false)
	expect(await app(page, '$refs.viewer.modelStats')).toBeNull()
	expect(errors).toEqual([])
})

test('after a first model that did not open, Retry, Dismiss and another file still work', async ({ page }) => {
	let broken = true
	const { errors } = await openViewer(page, server.url, { id: 7982, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', loads: false, fileStatus: () => broken ? 500 : 200 })
	const box = page.locator('.error-display')
	await expect(box).toBeVisible({ timeout: 30000 })
	broken = false
	await box.getByRole('button', { name: 'Retry' }).click()
	await expect.poll(() => app(page, 'modelLoaded'), { timeout: 20000 }).toBe(true)
	await expect(box).toHaveCount(0)

	await page.route('**/apps/threedviewer/api/file/7981*', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: EMPTY.body }))
	await page.reload()
	await expect.poll(() => app(page, 'modelLoaded'), { timeout: 20000 }).toBe(true)
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 7981, name: 'empty.stl' }))
	await expect(box).toBeVisible({ timeout: 20000 })
	await box.getByRole('button', { name: 'Dismiss' }).click()
	await expect(box).toHaveCount(0)
	expect(errors).toEqual([])
})

test('another file opens after a first one that did not', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, EMPTY, { user: 'alice', loads: false })
	await expect(page.locator('.error-display')).toBeVisible({ timeout: 20000 })
	await page.route('**/apps/threedviewer/api/file/7983*', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(10) }))
	// The camera and the controls work with nothing to show, and the loop draws
	await page.setViewportSize({ width: 900, height: 700 })
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 7983, name: 'cube.stl' }))
	await expect.poll(() => app(page, 'modelLoaded'), { timeout: 20000 }).toBe(true)
	await expect(page.locator('.error-display')).toHaveCount(0)
	await expect(page.locator('.toast')).toContainText('cube.stl')
	expect(errors).toEqual([])
})

test('the viewer with no file open shows its scene without saying a model was loaded', async ({ page }) => {
	await page.route('**/apps/threedviewer/api/files/list*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"folders":[{"name":"Models","path":"Models","files":[],"children":[]}],"files":[]}' }))
	await openViewer(page, server.url, { id: 7984, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', noFile: true, loads: false })
	const go = (name: string) => page.locator('.app-navigation').getByRole('link', { name, exact: true }).click()
	await go('By Folders')
	await expect(page.locator('.folder-card')).toBeVisible()
	await page.evaluate(() => { (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.toasts = [] })
	await go('Viewer')
	await expect.poll(() => app(page, '$refs.viewer?.modelStats?.meshes ?? 0'), { timeout: 20000 }).toBe(6)
	await page.waitForTimeout(500)
	// Read once: a toast goes by itself
	expect(await page.locator('.toast').count()).toBe(0)
})
