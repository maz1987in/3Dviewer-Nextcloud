/**
 * The light viewer's canvas is as large as the room it has, and stays so: the window is
 * resized, a phone turned, the Files sidebar opened. A drawing fills that room, so what
 * lies outside it is cut off.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { startServer, openViewer, PROJECT_ROOT } from './helpers/viewerServer'

const PLATE = { id: 9801, name: 'plate.dxf', body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/drawings/plate.dxf')) }
const VISITOR = { user: null, publicToken: 'size', lite: true }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** The canvas on the page and its picture's shape, and the room it has */
const sizes = (page: Page) => page.locator('.threedviewer-canvas').evaluate((element) => {
	const canvas = element as HTMLCanvasElement
	const { width, height } = canvas.getBoundingClientRect()
	const room = canvas.closest('.threedviewer-wrapper')!.getBoundingClientRect()
	return { width, height, room: [room.width, room.height], shape: Math.round(canvas.width / canvas.height * 100) / 100 }
})

/** How much of the canvas the drawing's ink spans each way, and whether it touches an edge */
const ink = (page: Page) => page.locator('.threedviewer-canvas').evaluate((element) => {
	const canvas = element as HTMLCanvasElement
	const copy = document.createElement('canvas')
	const width = copy.width = canvas.width
	const height = copy.height = canvas.height
	const context = copy.getContext('2d')!
	context.drawImage(canvas, 0, 0)
	const data = context.getImageData(0, 0, width, height).data
	let [left, right, top, bottom] = [width, 0, height, 0]
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const at = (y * width + x) * 4
			if (Math.abs(data[at] - data[0]) + Math.abs(data[at + 1] - data[1]) + Math.abs(data[at + 2] - data[2]) > 90) {
				left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
			}
		}
	}
	return { across: (right - left) / width, down: (bottom - top) / height, whole: left > 0 && top > 0 && right < width - 1 && bottom < height - 1 }
})

test('the picture follows the window, and still shows the whole drawing', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 800 })
	await openViewer(page, server.url, PLATE, VISITOR)
	await expect.poll(async () => (await ink(page)).whole).toBe(true)

	// A phone held upright: far narrower than the drawing was fitted to
	await page.setViewportSize({ width: 420, height: 800 })
	await expect.poll(() => sizes(page)).toMatchObject({ width: 420, height: 800, room: [420, 800], shape: 0.53 })
	const upright = await ink(page)
	expect(upright.whole).toBe(true)
	expect(upright.across).toBeGreaterThan(0.8)

	await page.setViewportSize({ width: 1200, height: 500 })
	await expect.poll(() => sizes(page)).toMatchObject({ width: 1200, height: 500, shape: 2.4 })
	const flat = await ink(page)
	expect(flat.whole).toBe(true)
	expect(flat.down).toBeGreaterThan(0.8)
})

test('a view the reader chose stays theirs when the window changes', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 800 })
	await openViewer(page, server.url, PLATE, VISITOR)
	await expect.poll(async () => (await ink(page)).whole).toBe(true)
	await page.mouse.move(600, 400)
	for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -200)
	await expect.poll(async () => (await ink(page)).whole).toBe(false)

	await page.setViewportSize({ width: 1200, height: 700 })
	await expect.poll(async () => (await sizes(page)).height).toBe(700)
	// Not fitted again: the drawing still runs past the edges
	expect((await ink(page)).whole).toBe(false)
})
