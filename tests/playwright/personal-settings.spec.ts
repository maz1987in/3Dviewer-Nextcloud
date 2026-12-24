/**
 * The personal settings: the page itself, the preview in Files that follows some of them, and
 * those of the full viewer that used to change nothing.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { test, expect, type Page } from '@playwright/test'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const CUBE = { id: 6701, name: 'cube.stl', body: stlCube(10) }
const APP = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'

/** Answer the settings route: with these, or failing until `fails` is taken away */
async function settings(page: Page, saved: object) {
	const state = { saved, fails: false }
	await page.route('**/apps/threedviewer/settings', (route) => {
		if (route.request().method() === 'PUT') {
			state.saved = route.request().postDataJSON().settings
		}
		return route.fulfill({ status: state.fails ? 503 : 200, contentType: 'application/json', body: JSON.stringify({ settings: state.saved }) })
	})
	return state
}

/** A page of Nextcloud's with one of the app's scripts on it */
async function openPage(page: Page, script: string, body: string) {
	await page.route('**/a-page', (route) => route.fulfill({
		status: 200,
		contentType: 'text/html',
		body: `<!doctype html><html><head data-user="alice" data-user-displayname="alice"><meta charset="utf-8"><meta name="requesttoken" content="t">
			<link rel="stylesheet" href="/css/${script}.css"><style>html, body { margin: 0; height: 100% }</style></head><body>${body}
			<script>
				window._oc_webroot = ''
				window.t = (_app, text, vars) => text.replace(/{(\\w+)}/g, (all, name) => vars?.[name] ?? all)
				window.n = (_app, one) => one
				window.OC = { config: { version: 'test' }, webroot: '', requestToken: 't', L10N: { translate: window.t }, filePath: (_app, type, file) => '/' + (type ? type + '/' : '') + file }
				window.OCA = { Viewer: { registerHandler: (handler) => { window.handler = handler } } }
				window.OCP = {}
			</script>
			<script type="module" src="/js/${script}.mjs"></script></body></html>`,
	}))
	await page.goto(`${server.url}a-page`)
}

const openSettings = (page: Page) => openPage(page, 'threedviewer-settings-personal', '<div id="threedviewer-personal-settings"></div>')

/** Open the cube as Files does: Nextcloud's Viewer renders the handler's component */
async function openPreview(page: Page) {
	await page.route(`**/apps/threedviewer/api/file/${CUBE.id}*`, (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: CUBE.body }))
	await openPage(page, 'threedviewer-main', '<div id="viewer" style="height: 100vh"></div>')
	await page.waitForFunction('window.handler')
	await page.evaluate(async (file) => {
		const { default: wrapper } = await (window as any).handler.component()
		const element = document.getElementById('viewer')
		const viewer = { davPath: '', filename: `/${file.name}`, basename: file.name, mime: 'model/stl', fileid: file.id, active: true, files: [], $refs: { container: element }, $el: element, $emit: () => {} }
		await wrapper.methods.mountVue3App.call(viewer);
		(window as any).preview = (element as any)._vnode.component.subTree.component.proxy
	}, { id: CUBE.id, name: CUBE.name })
	await page.waitForSelector('.viewer-bottom-actions', { timeout: 30000 })
	return page.evaluate(() => {
		const { scene, camera, controls } = (window as any).preview
		// In the settings' own number: the light itself is in three's units (src/utils/viewerLights.js)
		const ambient = Math.round(scene.children.find((c: any) => c.isAmbientLight).intensity / (0.9 * Math.PI) * 100) / 100
		return { background: scene.background.getHexString(), fov: camera.fov, zoomSpeed: controls.zoomSpeed, damping: controls.enableDamping, ambient }
	})
}

test('the preview in Files looks as the settings say', async ({ page }) => {
	await settings(page, { theme: { mode: 'dark' }, camera: { fov: 40 }, interaction: { zoomSpeed: 0.3, enableDamping: false }, lighting: { ambient: { intensity: 4 } } })
	expect(await openPreview(page)).toEqual({ background: '1a1a1a', fov: 40, zoomSpeed: 0.3, damping: false, ambient: 4 })
	// The cube is framed for that field of view: whole, and not a dot
	const height = await page.evaluate(() => {
		const { camera, linkModel, _THREE: THREE } = (window as any).preview
		const { min, max } = new THREE.Box3().setFromObject(linkModel)
		const heights = [min, max].flatMap((x) => [min, max].flatMap((y) => [min, max].map((z) => new THREE.Vector3(x.x, y.y, z.z).project(camera).y)))
		return { top: Math.max(...heights), bottom: Math.min(...heights) }
	})
	expect(height.top).toBeLessThan(1)
	expect(height.bottom).toBeGreaterThan(-1)
	expect(height.top - height.bottom).toBeGreaterThan(1)
})

test('the preview in Files has a look of its own with nothing saved', async ({ page }) => {
	await settings(page, [])
	expect(await openPreview(page)).toEqual({ background: 'f0f0f0', fov: 75, zoomSpeed: 1, damping: true, ambient: 2 })
})

test('the settings page shows one progress bar while re-indexing', async ({ page }) => {
	await settings(page, {})
	let indexed = () => {}
	const index = new Promise<void>((resolve) => { indexed = resolve })
	await page.route('**/api/files/index', async (route) => {
		await index
		await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
	})
	await page.route('**/api/files/index-status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"active":true,"processed":40,"total":100,"percent":40}}' }))
	await openSettings(page)
	expect(await page.getByRole('heading', { level: 2 }).allInnerTexts()).toEqual(['3D Viewer Configuration'])
	await page.getByRole('button', { name: 'Re-index now' }).click()
	await expect(page.getByText('40 / 100')).toHaveCount(1)
	await expect(page.getByRole('button', { name: 'Clear cache' })).toBeVisible()
	await expect(page.getByRole('button', { name: 'Retry skipped files' })).toBeVisible()
	indexed()
})

test('settings that could not be read are asked for again, and never saved over', async ({ page }) => {
	const state = await settings(page, { grid: { visible: false }, printCheck: { infill: 20 } })
	state.fails = true
	await openSettings(page)
	await expect(page.getByRole('alert')).toContainText('Could not load settings')
	await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0)
	state.fails = false
	await page.getByRole('button', { name: 'Retry' }).click()
	await page.getByText('Show Axes').click()
	await page.getByRole('button', { name: 'Save settings' }).click()
	await expect.poll(() => state.saved).toEqual({ grid: { visible: false }, printCheck: { infill: 20 }, axes: { visible: false } })
})

test('the viewer\'s tools name the theme it opened in', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('threedviewer:theme', 'light'))
	await settings(page, { theme: { mode: 'dark' } })
	await openViewer(page, server.url, CUBE)
	expect(await page.evaluate(`${APP}.$refs.viewer.scene.background.getHexString()`)).toBe('ffffff')
	expect(await page.evaluate(`${APP}.themeMode`)).toBe('light')
})

test('a theme chosen in the viewer is named on the settings page, and gives way to the saved one', async ({ page }) => {
	await page.goto(server.url)
	await page.evaluate(() => localStorage.setItem('threedviewer:theme', 'light'))
	await settings(page, { theme: { mode: 'dark' } })
	await openSettings(page)
	await expect(page.locator('.theme-note')).toContainText('chosen in its tools: Light.')
	await page.getByRole('button', { name: 'Apply the theme from these settings' }).click()
	await expect(page.locator('.theme-note')).toHaveCount(0)
	await openViewer(page, server.url, CUBE)
	expect(await page.evaluate(`${APP}.$refs.viewer.scene.background.getHexString()`)).toBe('1a1a1a')
	expect(await page.evaluate(`${APP}.themeMode`)).toBe('dark')
})

test('clipping planes saved before do not cut the model, in perspective or in the orthographic view', async ({ page }) => {
	await settings(page, { camera: { fov: 60, near: 50, far: 60 } })
	await openViewer(page, server.url, CUBE)
	const range = `(() => { const { camera } = ${APP}.$refs.viewer; const { near, far } = camera.camera.value; return { nearEnough: near < 1, farEnough: far > 1000, fov: camera.perspectiveCamera.value.fov } })()`
	const whole = { nearEnough: true, farEnough: true, fov: 60 }
	expect(await page.evaluate(range)).toEqual(whole)
	await page.evaluate(`${APP}.$refs.viewer.camera.toggleCameraProjection()`)
	expect(await page.evaluate(range)).toEqual(whole)
})

for (const shadows of [true, false]) {
	test(`a Rhino model is drawn ${shadows ? 'with' : 'without'} shadows, as the settings say`, async ({ page }) => {
		await settings(page, { performance: { enableShadows: shadows } })
		await openViewer(page, server.url, { id: 6702, name: 'blocks.3dm', body: readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/blocks.3dm')) })
		expect(await page.evaluate(`${APP}.$refs.viewer.renderer.shadowMap.enabled`)).toBe(shadows)
	})
}
