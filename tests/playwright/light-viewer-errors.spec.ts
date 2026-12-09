/**
 * The light viewer, on a public link, in an embed and in Files, says why a model did not
 * open. Nextcloud's Viewer shows only "Error loading" for a viewer that reports an error,
 * and a public page used to show nothing at all.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test('a model with nothing to draw says so, and what to check', async ({ page }) => {
	// A binary STL's header and a count of no triangles
	const { errors } = await openViewer(page, server.url, { id: 7951, name: 'empty.stl', body: Buffer.alloc(84) }, { user: null, publicToken: 'tok7951', lite: true, loads: false })

	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toBeVisible({ timeout: 20000 })
	await expect(alert).toContainText('This file has no model to show.')
	await expect(alert).toContainText('No geometry was found in this STL file.')
	await expect(alert).toContainText('Check that the model was saved with its geometry')
	// Nothing to photograph, measure or link to
	await expect(page.locator('.viewer-bottom-actions')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('a model that opens shows no message', async ({ page }) => {
	const cube = Buffer.alloc(84 + 50)
	cube.writeUInt32LE(1, 80)
	// One triangle
	;[[0, 0, 0], [10, 0, 0], [0, 10, 0]].forEach((v, i) => v.forEach((c, j) => cube.writeFloatLE(c, 84 + 12 + i * 12 + j * 4)))
	await openViewer(page, server.url, { id: 7952, name: 'one.stl', body: cube }, { user: null, publicToken: 'tok7952', lite: true })

	await expect(page.locator('.threedviewer-error')).toHaveCount(0)
	await expect(page.locator('.viewer-bottom-actions')).toBeVisible()
})

const visitor = (token: string) => ({ user: null, publicToken: token, lite: true, loads: false })
const viewerProxy = '(document.querySelector(\'#threedviewer-public\'))._vnode.component.subTree.component.proxy'

test('a model of a format that names other files says why too, and does not hand Nextcloud\'s Viewer an error', async ({ page }) => {
	let release = () => {}
	const gate = new Promise<void>((resolve) => { release = resolve })
	await openViewer(page, server.url, { id: 7953, name: 'empty.obj', body: '# nothing but a comment\n' }, { ...visitor('tok7953'), fileGate: gate })
	// Every event the viewer emits, from before the model arrives
	await page.waitForFunction(() => Boolean((document.querySelector('#threedviewer-public') as any)?._vnode?.component?.subTree?.component?.proxy))
	await page.evaluate((expr) => {
		const viewer = eval(expr)
		const emit = viewer.$emit.bind(viewer)
		;(window as any).__emitted = []
		viewer.$.emit = (name: string, ...args: unknown[]) => { (window as any).__emitted.push(name); return emit(name, ...args) }
	}, viewerProxy)
	release()

	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toContainText('No geometry was found in this OBJ file.', { timeout: 20000 })
	// Nextcloud's Viewer would put "Error loading" in its place
	expect(await page.evaluate(() => (window as any).__emitted)).not.toContain('error')
})

test('a file that is no longer there says it could not be found', async ({ page }) => {
	await openViewer(page, server.url, { id: 7954, name: 'gone.stl', body: '' }, { ...visitor('tok7954'), fileStatus: () => 404 })

	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toContainText('This file could not be found.', { timeout: 20000 })
})

test('a file that did not open, made active again, keeps its message and starts nothing', async ({ page }) => {
	await openViewer(page, server.url, { id: 7955, name: 'gone.stl', body: '' }, { ...visitor('tok7955'), fileStatus: () => 404 })
	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toContainText('This file could not be found.', { timeout: 20000 })
	let downloads = 0
	page.on('request', (request) => { if (/\/public\/file\/tok7955\/7955/.test(request.url())) downloads++ })

	// As Nextcloud's Viewer does when the file is swiped away and back
	await page.evaluate((expr) => {
		const viewer = eval(expr)
		viewer.isActive = false
		viewer.update()
	}, viewerProxy)
	await page.waitForTimeout(1000)

	await expect(alert).toContainText('This file could not be found.')
	await expect(page.locator('.threedviewer-progress')).toHaveCount(0)
	expect(downloads).toBe(0)
})

/** A browser with WebGL turned off: a canvas gives no WebGL context */
const withoutWebGL = (page) => page.addInitScript(() => {
	const getContext = HTMLCanvasElement.prototype.getContext
	HTMLCanvasElement.prototype.getContext = function(type, ...rest) {
		return /webgl/i.test(String(type)) ? null : getContext.call(this, type, ...rest)
	}
})

test('a browser that cannot start 3D graphics says so, not an empty page', async ({ page }) => {
	await withoutWebGL(page)
	await openViewer(page, server.url, { id: 7956, name: 'cube.stl', body: stlCube(10) }, visitor('tok7956'))

	const alert = page.locator('.threedviewer-error[role="alert"]')
	await expect(alert).toBeVisible({ timeout: 20000 })
	await expect(alert).toContainText('This browser could not start 3D graphics.')
	await expect(alert).toContainText('Turn on hardware acceleration in the browser\'s settings')
	await expect(page.locator('.viewer-bottom-actions')).toHaveCount(0)
})
