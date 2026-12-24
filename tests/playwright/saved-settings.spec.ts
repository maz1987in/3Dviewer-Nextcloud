/**
 * Personal settings the viewer cannot use: a field of view saved empty used to leave every
 * model a blank page, and the settings page let one be saved.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const APP = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'
const MODEL = { id: 6601, name: 'cube.stl', body: stlCube(10) }

/** Answer the settings route; what is saved is recorded */
async function settings(page: Page, saved: object) {
	const puts: object[] = []
	await page.route('**/apps/threedviewer/settings', (route) => {
		if (route.request().method() === 'PUT') {
			puts.push(route.request().postDataJSON().settings)
		}
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: saved }) })
	})
	return puts
}

for (const [fov, used] of [[null, 75], [3, 30]] as const) {
	test(`a model is drawn with a field of view saved as ${fov}`, async ({ page }) => {
		await settings(page, { camera: { fov } })
		await openViewer(page, server.url, MODEL)
		expect(await page.evaluate(`${APP}.$refs.viewer.camera.camera.value.fov`)).toBe(used)
		await expect.poll(() => page.evaluate(`${APP}.$refs.viewer.renderer.info.render.triangles`)).toBeGreaterThan(0)
	})
}

test('the settings page saves no field of view for a box left empty, and brings one typed into its range', async ({ page }) => {
	const puts = await settings(page, {})
	await page.route('**/settings-page', (route) => route.fulfill({
		status: 200,
		contentType: 'text/html',
		body: `<!doctype html><html><head><meta name="requesttoken" content="t"></head><body><div id="threedviewer-personal-settings"></div>
			<script>window._oc_webroot = ''; window.OC = { config: { version: 'test' }, webroot: '', requestToken: 't', L10N: { translate: (_app, text) => text } }; window.t = (_app, text) => text; window.n = (_app, one) => one; window.OCA = {}; window.OCP = {}</script>
			<script type="module" src="/js/threedviewer-settings-personal.mjs"></script></body></html>`,
	}))
	await page.goto(`${server.url}settings-page`)
	const box = page.getByRole('spinbutton', { name: 'Field of View' })
	const save = page.getByRole('button', { name: 'Save settings' })
	await box.fill('')
	await expect(box).toHaveValue('')
	await save.click()
	await expect(box).toHaveValue('75')
	await expect.poll(() => puts).toEqual([{}])

	await box.fill('')
	await box.pressSequentially('45')
	await expect(box).toHaveValue('45')
	await box.fill('3')
	await box.blur()
	await expect(box).toHaveValue('30')
	await save.click()
	await expect.poll(() => puts.at(-1)).toEqual({ camera: { fov: 30 } })
})
