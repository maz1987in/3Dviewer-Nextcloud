/**
 * Grid and Axes, switched on and off: what they draw follows the switches, also when they
 * were off as the viewer opened, and is as large as the model asks for.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const APP = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'
const MODEL = { id: 6401, name: 'cube.stl', body: stlCube(60) }
const SCAN = { id: 6402, name: 'cube.xyz', body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/pointclouds/cube.xyz')) }

/** How far each grid and set of axes drawn in the scene reaches */
const drawn = (page: Page) => page.evaluate(`(() => {
	const reach = (type) => ${APP}.$refs.viewer.scene.children
		.filter((child) => child.type === type && child.visible)
		.map((child) => { child.geometry.computeBoundingBox(); return child.geometry.boundingBox.max.x })
	return { grid: reach('GridHelper'), axes: reach('AxesHelper') }
})()`)
const toggle = (page: Page, name: string) => page.locator('.slide-out-panel').getByText(name, { exact: true }).first().click()

test('switched on, they appear though they were off when the viewer opened', async ({ page }) => {
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: { grid: { visible: false }, axes: { visible: false } } }) }))
	const { errors } = await openViewer(page, server.url, MODEL)
	expect(await drawn(page)).toEqual({ grid: [], axes: [] })
	await toggle(page, 'Grid')
	await expect.poll(() => drawn(page)).toEqual({ grid: [50], axes: [] })
	await toggle(page, 'Axes')
	await expect.poll(() => drawn(page)).toEqual({ grid: [50], axes: [15] })
	expect(errors).toEqual([])
})

test('a scan turned with them off leaves them off', async ({ page }) => {
	await openViewer(page, server.url, SCAN)
	await toggle(page, 'Grid')
	await toggle(page, 'Axes')
	await expect.poll(() => drawn(page)).toEqual({ grid: [], axes: [] })
	await page.evaluate(`${APP}.$refs.viewer.setUp('+y')`)
	await page.evaluate(`${APP}.$refs.viewer.setUp('-y')`)
	expect(await drawn(page)).toEqual({ grid: [], axes: [] })
})

test('a colour chosen for the grid leaves it as large as it was, and off if it is off', async ({ page }) => {
	await openViewer(page, server.url, MODEL)
	const colour = (hex: string) => page.evaluate(`${APP}.onSetPaletteColor({ key: 'gridColor', hex: '${hex}' })`)
	await colour('#ff0000')
	await page.waitForTimeout(200)
	expect(await drawn(page)).toEqual({ grid: [50], axes: [15] })
	await toggle(page, 'Grid')
	await colour('#0000ff')
	await toggle(page, 'Grid')
	await expect.poll(() => drawn(page)).toEqual({ grid: [50], axes: [15] })
})
