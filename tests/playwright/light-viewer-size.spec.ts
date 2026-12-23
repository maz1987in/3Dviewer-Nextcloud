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

test('a window resized while the model loads leaves the progress readable', async ({ page }) => {
	await page.setViewportSize({ width: 1200, height: 800 })
	let answer = () => {}
	const fileGate = new Promise<void>((resolve) => { answer = resolve })
	await openViewer(page, server.url, { ...PLATE, id: 9802 }, { ...VISITOR, publicToken: 'slow', fileGate, loads: false })
	await expect(page.locator('.threedviewer-progress')).toContainText(/download/i)

	await page.setViewportSize({ width: 900, height: 700 })
	await expect.poll(async () => (await sizes(page)).height).toBe(700)
	await page.waitForTimeout(300)
	// Its text is white, on the canvas's black before the first frame; the empty scene is near white
	const corner = await page.screenshot({ clip: { x: 5, y: 5, width: 1, height: 1 } })
	const [red] = await page.evaluate(async (png) => {
		const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
		const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!
		context.drawImage(picture, 0, 0)
		return [...context.getImageData(0, 0, 1, 1).data]
	}, corner.toString('base64'))
	expect(red).toBeLessThan(60)

	answer()
	await page.waitForSelector('.viewer-bottom-actions', { timeout: 30000 })
	await expect.poll(async () => (await ink(page)).whole).toBe(true)
})

test('a DWG on a public link opens, and shows whole', async ({ page }) => {
	const body = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/drawings/sample_2000.dwg'))
	await openViewer(page, server.url, { id: 9803, name: 'sample_2000.dwg', body }, { ...VISITOR, publicToken: 'dwg' })
	await page.waitForSelector('.viewer-bottom-actions', { timeout: 30000 })
	await expect.poll(async () => (await ink(page)).whole).toBe(true)
	const { across, down } = await ink(page)
	expect(Math.max(across, down)).toBeGreaterThan(0.5)
})
