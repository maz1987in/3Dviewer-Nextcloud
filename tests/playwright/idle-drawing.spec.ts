/**
 * A model left on the screen is drawn a few times a second, not at full rate, in both
 * viewers; anything the person does brings the full rate back. Counted in the draws the
 * page asks the graphics card for.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

// Small, so that a CI runner drawing in software reaches a full rate well above the resting one
test.use({ viewport: { width: 800, height: 450 } })

const CUBE = { id: 8501, name: 'cube.stl', body: stlCube(10) }

/** Counts the pictures drawn on canvases on the page: each starts by clearing the canvas. */
const countPictures = (page: Page) => page.addInitScript(() => {
	const w = window as any
	w.__pictures = 0
	const clear = WebGL2RenderingContext.prototype.clear
	WebGL2RenderingContext.prototype.clear = function(mask) {
		if ((this.canvas as HTMLCanvasElement).isConnected && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null) w.__pictures++
		return clear.call(this, mask)
	}
})
const picturesASecond = (page: Page) => page.evaluate(async () => {
	const w = window as any
	const from = w.__pictures
	const at = performance.now()
	await new Promise((resolve) => setTimeout(resolve, 2000))
	return (w.__pictures - from) * 1000 / (performance.now() - at)
})

for (const lite of [false, true]) {
	test(`the ${lite ? 'light' : 'full'} viewer rests while nothing moves, and wakes on a drag`, async ({ page }) => {
		await countPictures(page)
		const { errors } = await openViewer(page, server.url, CUBE, lite ? { user: null, publicToken: 'idletok', lite: true } : { user: 'alice', openPanel: false })

		// 4 a second; the view cube, which has not turned, adds none
		await expect.poll(() => picturesASecond(page), { timeout: 20000 }).toBeLessThan(6)

		const box = (await page.locator('canvas').first().boundingBox())!
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
		await page.mouse.down()
		// Dragged until it is drawn at a full rate: a busy machine may need a few seconds for one
		let dragging = true
		const drag = (async () => {
			for (let i = 0; dragging; i++) {
				await page.mouse.move(box.x + box.width / 2 + (i % 20) * 5, box.y + box.height / 2)
				await page.waitForTimeout(50)
			}
		})()
		await expect.poll(() => picturesASecond(page), { timeout: 20000 }).toBeGreaterThan(8)
			.finally(() => { dragging = false })
		await drag
		await page.mouse.up()
		// The glide after the drag ends, and it rests again
		await expect.poll(() => picturesASecond(page), { timeout: 20000 }).toBeLessThan(6)
		expect(errors).toEqual([])
	})
}

test('the frame rate shown after a slow load is the model\'s, with nobody touching it', async ({ page }) => {
	// A frame now and then while the model loads. Soon after its first picture something takes
	// longer than the time a picture stands still before it rests
	await page.addInitScript(() => {
		const busy = (ms: number) => { for (const end = performance.now() + ms; performance.now() < end;); }
		let drawn = false
		const { clear, drawArrays } = WebGL2RenderingContext.prototype
		WebGL2RenderingContext.prototype.clear = function(mask) {
			if (!drawn) busy(300)
			return clear.call(this, mask)
		}
		WebGL2RenderingContext.prototype.drawArrays = function(mode, first, count) {
			if (!drawn && count === 36) {
				drawn = true
				;(window as any).__modelDrawn = true
				setTimeout(() => busy(3000), 400)
			}
			return drawArrays.call(this, mode, first, count)
		}
	})
	await openViewer(page, server.url, CUBE, { user: 'alice', openPanel: false })
	expect(await page.evaluate(() => (window as any).__modelDrawn)).toBe(true)
	const shown = async () => Number.parseInt(await page.locator('.fps-value').innerText()) || 0
	await expect.poll(shown, { timeout: 20000 }).toBeGreaterThan(6)
	// It keeps that number while it rests
	await page.waitForTimeout(4000)
	expect(await shown()).toBeGreaterThan(6)
})

test('a splat rests too, once it is sorted', async ({ page }) => {
	await countPictures(page)
	await openViewer(page, server.url, { id: 8502, name: 'grid.splat', body: fs.readFileSync('tests/fixtures/splats/grid.splat') }, { user: 'alice', openPanel: false })
	await expect.poll(() => picturesASecond(page), { timeout: 30000 }).toBeLessThan(10)
})

test('a phone with 3 pixels to a CSS pixel draws a public link at 2', async ({ browser }) => {
	const context = await browser.newContext({ deviceScaleFactor: 3, viewport: { width: 400, height: 700 } })
	const page = await context.newPage()
	await openViewer(page, server.url, CUBE, { user: null, publicToken: 'ratiotok', lite: true })
	const ratio = await page.evaluate(() => {
		const canvas = document.querySelector('canvas')!
		return canvas.width / canvas.clientWidth
	})
	expect(ratio).toBeCloseTo(2, 1)
	await context.close()
})
