/**
 * Working with notes in the viewer: placing them, finding them, and not losing what was
 * written, against a stand-in for the notes routes.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer } from './helpers/viewerServer'
import { middle, openWithNotes, turnOn } from './helpers/notesServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })
test.setTimeout(90_000)

const viewerOf = '__THREEDVIEWER_APP'
const cameraAt = (page: Page) => page.evaluate((key) => (window as any)[key].$.subTree.component.proxy.$refs.viewer.getViewState().camera.position, viewerOf)

/** Turn the model with the left button: from one point on it to another */
async function orbit(page: Page) {
	const { x, y } = await middle(page)
	const before = await cameraAt(page)
	await page.mouse.move(x - 60, y)
	await page.mouse.down()
	await page.mouse.move(x + 10, y + 10, { steps: 10 })
	await page.mouse.up()
	await expect.poll(() => cameraAt(page)).not.toEqual(before)
}

test.describe('turning the model with a tool on', () => {
	test('adds no note; a click does', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, [])
		await turnOn(page, /^Annotation/)
		await orbit(page)
		await expect(page.locator('.annotation-item')).toHaveCount(0)
		expect(sent).toEqual([])

		const { x, y } = await middle(page)
		await page.mouse.click(x, y)
		await expect(page.locator('.annotation-item')).toHaveCount(1)
		await expect.poll(() => sent.length).toBe(1)
	})

	test('takes no measuring point; clicks do', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, [])
		await turnOn(page, /^Measure/)
		await orbit(page)
		await orbit(page)
		await expect(page.locator('.measurement-item')).toHaveCount(0)

		const { x, y } = await middle(page)
		await page.mouse.click(x - 20, y)
		await page.mouse.click(x + 20, y)
		await expect(page.locator('.measurement-item')).toHaveCount(1)
		await expect.poll(() => sent.length).toBe(1)
	})
})
