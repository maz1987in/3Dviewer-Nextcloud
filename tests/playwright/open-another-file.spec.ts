/**
 * Opening another model without leaving the app: the bar over it, the tools panel, the
 * address and the browser's Back and Forward all say what is on the screen.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

const FIRST = { id: 6201, name: 'cube.stl', body: stlCube(10) }
const SECOND = { id: 6202, name: 'triangle.ply', extension: 'ply', path: '/models/parts/triangle.ply', folder_path: '/models/parts', size: 100, mtime: 1 }
const SPLAT = { id: 6203, name: 'grid.splat', extension: 'splat', path: '/models/grid.splat', folder_path: '/models', size: 100, mtime: 1 }
const fixture = (name: string) => fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures', name))

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const APP = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'

test.beforeEach(async ({ page }) => {
	await page.route(`**/apps/threedviewer/api/file/${SECOND.id}*`, (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fixture('triangle.ply') }))
})

/** Pick a file from the file browser, which takes the viewer's place meanwhile */
async function pick(page: Page, file: typeof SECOND) {
	await page.evaluate(`${APP}.onNavigateFolder(${JSON.stringify({ name: 'models', path: '/models', files: [SECOND, SPLAT] })})`)
	await page.getByText(file.name).first().click()
}

/** The file the viewer has been given, and whether its model is in the scene */
const shown = (page: Page) => page.evaluate(`(() => {
	const viewer = ${APP}.$refs.viewer
	return { id: Number(viewer?.fileId ?? 0), model: !!viewer?.modelRoot, loading: !!viewer?.isLoading }
})()`)

test('the bar names the file open, and Back and Forward go between the files', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, FIRST, { user: 'alice', openPanel: false })
	const start = page.url()
	const [name, kind] = [page.locator('.model-name'), page.locator('.model-meta')]
	await expect(name).toHaveText('cube.stl')

	await pick(page, SECOND)
	await expect(name).toHaveText('triangle.ply')
	await expect(kind).toHaveText('PLY')
	await expect.poll(() => shown(page)).toEqual({ id: SECOND.id, model: true, loading: false })

	await page.goBack()
	expect(page.url()).toBe(start)
	await expect(name).toHaveText('cube.stl')
	await expect(kind).toHaveText('STL')
	await expect.poll(() => shown(page)).toEqual({ id: FIRST.id, model: true, loading: false })

	await page.goForward()
	expect(page.url()).toContain(`/f/${SECOND.id}`)
	await expect(name).toHaveText('triangle.ply')
	await expect.poll(() => shown(page)).toEqual({ id: SECOND.id, model: true, loading: false })
	expect(errors).toEqual([])
})

test('Back to a place made by "Skip to main content" shows the file it was made on', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, FIRST, { user: 'alice', openPanel: false })
	const skip = page.locator('.vue-skip-actions a[href="#app-content-vue"]')
	// Twice: the second time takes the place of the first in the history
	for (let i = 0; i < 2; i++) {
		await skip.focus()
		await page.keyboard.press('Enter')
		await expect.poll(() => page.url()).toContain('#app-content-vue')
	}
	const skipped = page.url()

	await pick(page, SECOND)
	await expect.poll(() => shown(page)).toEqual({ id: SECOND.id, model: true, loading: false })
	await page.goBack()
	expect(page.url()).toBe(skipped)
	await expect(page.locator('.model-name')).toHaveText('cube.stl')
	await expect.poll(() => shown(page)).toEqual({ id: FIRST.id, model: true, loading: false })
	expect(errors).toEqual([])
})

test('Back while a model is still on its way shows the one before it', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, FIRST, { user: 'alice', openPanel: false })
	let answer = () => {}
	const gate = new Promise<void>((resolve) => { answer = resolve })
	let asked = 0
	await page.route(`**/apps/threedviewer/api/file/${SPLAT.id}*`, async (route) => {
		asked++
		await gate
		await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fixture('splats/grid.splat') }).catch(() => {})
	})
	await pick(page, SPLAT)
	await expect.poll(() => asked).toBe(1)
	await page.goBack()
	answer()
	await expect.poll(() => shown(page)).toEqual({ id: FIRST.id, model: true, loading: false })
	await expect(page.locator('.model-name')).toHaveText('cube.stl')
	await expect(page.locator('.error-display')).toBeHidden()
	expect(errors).toEqual([])
})

test('opened without a file, the bar names the one picked, and Back leaves none open', async ({ page }) => {
	await openViewer(page, server.url, FIRST, { user: 'alice', noFile: true, loads: false })
	await expect(page.locator('.model-name')).toHaveText('3D Viewer')
	await expect(page.getByText('No model open')).toBeVisible({ timeout: 20000 })

	await pick(page, SECOND)
	await expect(page.locator('.model-name')).toHaveText('triangle.ply')
	await expect.poll(() => shown(page)).toMatchObject({ id: SECOND.id, model: true })

	await page.goBack()
	await expect(page.locator('.model-name')).toHaveText('3D Viewer')
	await expect(page.getByText('No model open')).toBeVisible()
	expect(await shown(page)).toMatchObject({ id: 0 })
})

test('Viewer, in the navigation, keeps the model that is open, and returns to it from the file browser', async ({ page }) => {
	await openViewer(page, server.url, FIRST, { user: 'alice', openPanel: false })
	const start = page.url()
	const viewerEntry = page.locator('#app-navigation-vue, .app-navigation').getByText('Viewer', { exact: true }).first()
	await viewerEntry.click()
	await page.waitForTimeout(300)
	expect(page.url()).toBe(start)
	await expect(page.getByText('No model open')).toBeHidden()
	expect(await shown(page)).toMatchObject({ id: FIRST.id, model: true })

	await page.evaluate(`${APP}.onNavigateFolder(${JSON.stringify({ name: 'models', path: '/models', files: [SECOND] })})`)
	await expect(page.locator('#viewer-wrapper')).toBeHidden()
	await viewerEntry.click()
	await expect(page.locator('.model-name')).toHaveText('cube.stl')
	await expect.poll(() => shown(page)).toEqual({ id: FIRST.id, model: true, loading: false })
	expect(page.url()).toBe(start)
})

test.describe('tools left on', () => {
	/** What the tools panel says is on, and what is */
	const tools = (page: Page) => page.evaluate(`(() => {
		const app = ${APP}
		const viewer = app.$refs.viewer
		return {
			panel: [app.clippingActive, app.clippingPosition, app.renderMode, app.lightingPreset, app.cameraType, app.measurementMode],
			viewer: [viewer.clippingPlane.isActive.value, viewer.clippingPlane.position.value, viewer.renderMode.mode.value, viewer.lightingPresets.currentPreset.value, viewer.cameraType, viewer.measurementActive],
		}
	})()`) as Promise<{ panel: unknown[], viewer: unknown[] }>

	const turnOn = async (page: Page) => {
		const panel = page.locator('.slide-out-panel')
		await panel.getByRole('button', { name: /Perspective/ }).click()
		await panel.getByText('Clay', { exact: true }).click()
		await panel.getByText('Outdoor', { exact: true }).click()
		await panel.getByRole('button', { name: /^Measurement/ }).click()
		await panel.getByRole('button', { name: /^Cross-Section/ }).click()
		await page.evaluate(`${APP}.onSetClippingPosition(0.3)`)
		const { panel: on, viewer } = await tools(page)
		expect(on).toEqual([true, 0.3, 'clay', 'outdoor', 'orthographic', true])
		expect(viewer).toEqual(on)
	}

	test('the panel shows the next model\'s tools as they are', async ({ page }) => {
		await openViewer(page, server.url, FIRST)
		await turnOn(page)
		await pick(page, SECOND)
		await expect.poll(() => shown(page)).toMatchObject({ id: SECOND.id, model: true, loading: false })
		const { panel, viewer } = await tools(page)
		expect(panel).toEqual(viewer)
		await expect(page.locator('.slide-out-panel').getByRole('button', { name: /Perspective/ })).toBeVisible()
	})

	test('none is switched on by opening a splat, which has none of them', async ({ page }) => {
		await page.route(`**/apps/threedviewer/api/file/${SPLAT.id}*`, (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fixture('splats/grid.splat') }))
		await openViewer(page, server.url, FIRST)
		await turnOn(page)
		await pick(page, SPLAT)
		await expect.poll(() => shown(page), { timeout: 30000 }).toMatchObject({ id: SPLAT.id, model: true, loading: false })
		await page.waitForTimeout(500)
		const { panel, viewer } = await tools(page)
		expect(panel).toEqual(viewer)
		expect(viewer[0]).toBe(false)
		expect(viewer[5]).toBe(false)
	})
})
