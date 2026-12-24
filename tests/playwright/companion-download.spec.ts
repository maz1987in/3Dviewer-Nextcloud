/**
 * An OBJ on a slow connection: the viewer says how much of it has arrived, as it does for an
 * STL, and Cancel loading stops the download. It showed an empty bar until all of it was
 * there, and went on downloading after a cancel, the textures too.
 */
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import http from 'http'
import type { AddressInfo } from 'net'
import { startServer, openViewer } from './helpers/viewerServer'

const OBJ_BYTES = 8 * 1024 * 1024
const MTL = 'newmtl wood\nKd 1 0 0\n'

let server: { url: string, close: () => Promise<void> }
/** Sends an OBJ a quarter at a time, when `next` is called, and its MTL at once */
let slow: http.Server
let slowUrl: string
let next: () => void
let closed: boolean
let asked: string[]

test.beforeAll(async () => {
	server = await startServer()
	slow = http.createServer((req, res) => {
		asked.push(req.url ?? '')
		if (req.url !== '/model') {
			res.end(MTL)
			return
		}
		const head = 'mtllib slow.mtl\nusemtl wood\nv 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n'
		const body = Buffer.from(head + '#'.repeat(OBJ_BYTES - head.length))
		let at = 0
		next = () => {
			res.write(body.subarray(at, at += OBJ_BYTES / 4))
			if (at >= OBJ_BYTES) {
				res.end()
			}
		}
		res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': OBJ_BYTES })
		res.on('close', () => { closed = true })
		next()
	})
	await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve))
	slowUrl = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`
})
test.beforeEach(() => {
	closed = false
	asked = []
})
test.afterAll(async () => {
	slow.closeAllConnections()
	slow.close()
	await server.close()
})

async function open(page: Page, viewer: object = {}) {
	const publicToken = 'lite' in viewer ? 'shareToken' : null
	await page.route('**/apps/threedviewer/api/files/find*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":62,"mtime":1,"size":21}' }))
	await page.route('**/apps/threedviewer/api/file/62', (route) => route.continue({ url: `${slowUrl}/mtl` }))
	await page.route('**/dep/slow.mtl', (route) => route.continue({ url: `${slowUrl}/mtl` }))
	await openViewer(page, server.url, { id: 61, name: 'slow.obj', body: '' }, { user: publicToken ? null : 'alice', publicToken, loads: false, fileGate: new Promise(() => {}), ...viewer })
	// Later routes are asked first, and the page asks for the model only once it has started
	await page.route(/\/(api|public)\/file\/(shareToken\/)?61$/, (route) => route.continue({ url: `${slowUrl}/model` }))
	await page.reload()
}

test('the full viewer says how much of an OBJ has arrived, and stops when cancelled', async ({ page }) => {
	await open(page)
	const loading = page.locator('.loading-content')
	await expect(loading.locator('.loading-percentage')).toHaveText('25%', { timeout: 30000 })
	await expect(loading).toContainText('Downloading model…')
	next()
	await expect(loading.locator('.loading-percentage')).toHaveText('50%')
	if (process.env.SHOTS) {
		await page.screenshot({ path: `${process.env.SHOTS}/full.png` })
	}

	await loading.getByRole('button', { name: 'Cancel loading' }).click()

	await expect.poll(() => closed).toBe(true)
	await expect(loading).toBeHidden()
	expect(asked.filter((url) => url !== '/model')).toEqual([])
	await expect(page.locator('.error-display')).toHaveCount(0)
})

test('the full viewer opens it, with its material, once it has all arrived', async ({ page }) => {
	await open(page)
	await expect(page.locator('.loading-percentage')).toHaveText('25%', { timeout: 30000 })
	next()
	next()
	next()
	await page.waitForFunction(() => (window as any).__LOAD_COMPLETE === true, null, { timeout: 30000 })
	expect(asked).toEqual(expect.arrayContaining(['/model', '/mtl']))
})

test('the light viewer says how much has arrived', async ({ page }) => {
	await open(page, { lite: true })
	const progress = page.locator('.threedviewer-progress')
	await expect(progress).toContainText('2 MB / 8 MB', { timeout: 30000 })
	if (process.env.SHOTS) {
		await page.screenshot({ path: `${process.env.SHOTS}/light.png` })
	}
	next()
	next()
	next()
	await page.waitForSelector('.viewer-bottom-actions', { timeout: 30000 })
})
