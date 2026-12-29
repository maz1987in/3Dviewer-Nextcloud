/**
 * The viewer's messages ("Model loaded") come up at the right, where the tools panel and the
 * cards beside it are: they go to the nearest place that nothing stands on.
 */
import { readFileSync } from 'fs'
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const app = '(window).__THREEDVIEWER_APP.$.subTree.component.proxy'
/** Show a message that stays. */
const say = (page: Page) => page.evaluate(`${app}.pushToast({ type: 'info', title: 'Saved', message: 'A message long enough to take all of the width that a message may take', timeout: 0 })`)
const toast = (page: Page) => page.locator('.toast', { hasText: 'A message long enough' })
/** What stands on the page, and does not only lie over all of it, that the message covers some of. */
const covered = (page: Page) => page.evaluate(() => {
	const message = document.querySelector('.toast-container')!.getBoundingClientRect()
	// A panel that scrolls shows only some of its buttons: the rest lie outside it, unseen
	const seen = (element: Element) => {
		let { left, right, top, bottom } = element.getBoundingClientRect()
		for (let around = element.parentElement; around; around = around.parentElement) {
			if (getComputedStyle(around).overflowY !== 'visible') {
				const edge = around.getBoundingClientRect()
				left = Math.max(left, edge.left)
				right = Math.min(right, edge.right)
				top = Math.max(top, edge.top)
				bottom = Math.min(bottom, edge.bottom)
			}
		}
		return { left, right, top, bottom, width: right - left }
	}
	return [...document.querySelectorAll('button, input, select, a, h2, h3')]
		.filter((element) => !element.closest('.toast-container') && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
		.filter((element) => {
			const box = seen(element)
			return box.width > 1 && box.bottom > box.top && box.left < message.right && message.left < box.right && box.top < message.bottom && message.top < box.bottom
		})
		.map((element) => element.getAttribute('aria-label') || element.textContent!.trim())
})
/** The page as in Nextcloud, whose own bar is above the app: a message is placed in the window. */
async function open(page: Page, width: number) {
	await page.setViewportSize({ width, height: 800 })
	await openViewer(page, server.url, { id: 5151, name: 'cube.stl', body: stlCube(10) })
	await page.addStyleTag({ content: '#content-vue { position: fixed !important; inset: 50px 0 0 !important; height: auto !important; margin: 0 !important; width: 100% !important }' })
	await expect(page.locator('.slide-out-panel')).toBeVisible()
}
const toggleTools = (page: Page) => page.locator('[aria-label="Toggle tools panel"]').click()
/** The message on the page covers nothing, and is whole. */
async function clear(page: Page) {
	await expect.poll(() => covered(page)).toEqual([])
	const box = (await toast(page).boundingBox())!
	expect(box.x).toBeGreaterThanOrEqual(0)
	expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
}

for (const direction of ['ltr', 'rtl']) {
	test(`a message covers neither the tools panel nor the notes beside it (${direction})`, async ({ page }) => {
		await open(page, 1280)
		await page.evaluate((dir) => { document.documentElement.dir = dir }, direction)
		await say(page)
		await expect(toast(page)).toBeVisible()
		await clear(page)

		// It steps aside for what opens while it is up
		await page.evaluate(`${app}.$refs.viewer.toggleAnnotationMode()`)
		await expect(page.locator('.annotation-overlay')).toBeVisible()
		await clear(page)
		await toggleTools(page)
		await expect(page.locator('.slide-out-panel')).toBeHidden()
		await clear(page)
	})
}

for (const width of [1280, 1440]) {
	test(`a message leaves the buttons of a comparison free (${width} wide)`, async ({ page }) => {
		const listing = readFileSync(new URL('../fixtures/versions/owner-two-versions.xml', import.meta.url), 'utf8')
		await page.route('**/remote.php/dav/versions/**', (route) => route.request().method() === 'PROPFIND'
			? route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: listing })
			: route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(20) }))
		await open(page, width)
		await page.getByRole('button', { name: 'Compare with earlier version' }).click()
		await page.locator('.version-row').first().click()
		await expect(page.getByRole('button', { name: 'Overlay' })).toBeVisible()
		await say(page)
		await clear(page)
		await toggleTools(page)
		await expect(page.locator('.slide-out-panel')).toBeHidden()
		await clear(page)
	})

	test(`a message leaves Print check free, at the other side (${width} wide)`, async ({ page }) => {
		await open(page, width)
		await page.evaluate(`${app}.onTogglePrintCheck()`)
		await expect(page.locator('.print-check-card')).toBeVisible()
		// As long as a card gets, so there is no place under it either
		await page.addStyleTag({ content: '.print-check-card { height: 90%; }' })
		await say(page)
		await clear(page)
	})
}

test('with nothing beside it, a message comes up at the end of the window', async ({ page }) => {
	await open(page, 1440)
	await toggleTools(page)
	await expect(page.locator('.slide-out-panel')).toBeHidden()
	await say(page)
	await expect(toast(page)).toBeVisible()
	const box = (await toast(page).boundingBox())!
	expect(box.x + box.width).toBeCloseTo(1440 - 12, 0)
})

test('two messages do not touch', async ({ page }) => {
	await openViewer(page, server.url, { id: 7171, name: 'cube.stl', body: stlCube(10) })
	await say(page)
	await say(page)
	await expect(toast(page)).toHaveCount(2)
	const gap = () => page.evaluate(() => {
		const [first, second] = [...document.querySelectorAll('.toast')].slice(-2).map((element) => element.getBoundingClientRect())
		return second.top - first.bottom
	})
	await expect.poll(gap).toBeCloseTo(8, 0)
})
