/**
 * The viewer's messages ("Model loaded") come up at the right, where the tools panel and the
 * cards beside it are: they step aside for these, as the cards do for the panel.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const app = '(window).__THREEDVIEWER_APP.$.subTree.component.proxy'
/** Show a message that stays. */
const say = (page: Page) => page.evaluate(`${app}.pushToast({ type: 'info', title: 'Saved', message: 'A message long enough to take all of the width that a message may take', timeout: 0 })`)
const toast = (page: Page) => page.locator('.toast', { hasText: 'A message long enough' })
/** Whether two boxes on the page share some of it. */
const overlap = (page: Page, a: string, b: string) => page.evaluate(([one, other]) => {
	const [p, q] = [one, other].map((selector) => document.querySelector(selector)!.getBoundingClientRect())
	return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom
}, [a, b])

for (const [direction, locale] of [['left to right', undefined], ['right to left', 'ar']] as const) {
	test(`a message covers neither the tools panel nor the notes beside it (${direction})`, async ({ page }) => {
		await openViewer(page, server.url, { id: 7171, name: 'cube.stl', body: stlCube(10) })
		if (locale) await page.evaluate(() => { document.documentElement.dir = 'rtl' })
		await expect(page.locator('.slide-out-panel')).toBeVisible()
		await say(page)
		await expect(toast(page)).toBeVisible()
		await expect.poll(() => overlap(page, '.toast-container', '.slide-out-panel')).toBe(false)

		await page.evaluate(`${app}.$refs.viewer.toggleAnnotationMode()`)
		await expect(page.locator('.annotation-overlay')).toBeVisible()
		await expect.poll(() => overlap(page, '.toast-container', '.annotation-overlay')).toBe(false)
		expect(await overlap(page, '.toast-container', '.slide-out-panel')).toBe(false)

		// Only the notes left
		await page.locator('[aria-label="Toggle tools panel"]').click()
		await expect(page.locator('.slide-out-panel')).toBeHidden()
		await expect.poll(() => overlap(page, '.toast-container', '.annotation-overlay')).toBe(false)
	})
}

test('a message stays whole in a window too narrow for all three', async ({ page }) => {
	await page.setViewportSize({ width: 820, height: 700 })
	await openViewer(page, server.url, { id: 7171, name: 'cube.stl', body: stlCube(10) })
	await page.evaluate(`${app}.$refs.viewer.toggleAnnotationMode()`)
	await expect(page.locator('.annotation-overlay')).toBeVisible()
	await say(page)
	await expect(toast(page)).toBeVisible()
	const box = (await toast(page).boundingBox())!
	expect(box.x).toBeGreaterThanOrEqual(0)
	expect(box.x + box.width).toBeLessThanOrEqual(820)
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
