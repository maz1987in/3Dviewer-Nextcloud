/**
 * An earlier version clicked in the Versions tab of the Files sidebar opens in the light
 * viewer. The tab hands the viewer the version, not a file: Nextcloud 33-35 give no file id
 * and a date for a name, and 36 the file's id with a path that ends in the version's
 * timestamp. Only the version's WebDAV address says which bytes are meant.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { fileOf, openInFilesViewer } from './helpers/filesViewerHost'
import { PROJECT_ROOT, startServer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const DAV = '/remote.php/dav/versions/alice/versions/123/1766000000'
const SHAPES = {
	'Nextcloud 33 to 35': { davPath: '', source: `http://127.0.0.1${DAV}`, filename: '/versions/alice/versions/123/1766000000', basename: 'December 17, 2025 7:33 PM', fileid: undefined },
	'Nextcloud 36': { davPath: `http://127.0.0.1${DAV}`, filename: '/1766000000', basename: '1766000000', fileid: 123 },
}

/** Serve one version of a file as the versions collection does, and record what is asked */
async function serveVersion(page: Page, asked: string[], name: string, body: string | Buffer, dir = '/Models') {
	page.on('request', (request) => {
		const { pathname } = new URL(request.url())
		if (/remote\.php|\/api\//.test(pathname)) asked.push(`${request.method()} ${pathname}`)
	})
	await page.route(`**${DAV}`, (route) => route.fulfill({
		contentType: 'application/octet-stream',
		headers: { 'Content-Disposition': `attachment; filename*=UTF-8\'\'${encodeURIComponent(name)}; filename="${encodeURIComponent(name)}"` },
		body,
	}))
	await page.route(/\/api\/thumbnails\/status/, (route) => route.fulfill({
		contentType: 'application/json',
		body: JSON.stringify({ files: { 123: { name, dir, size: 1, etag: 'live', canEdit: true, hasThumbnail: false, hasStats: false } } }),
	}))
}

for (const [server36, shape] of Object.entries(SHAPES)) {
	test(`an earlier version opens (${server36})`, async ({ page }) => {
		const asked: string[] = []
		const props = Object.fromEntries(Object.entries(shape).map(([key, value]) => [key, typeof value === 'string' ? value.replace('http://127.0.0.1/', server.url) : value]))
		await openInFilesViewer(page, server.url, [{ id: 1, name: 'version', body: '', props }], () => serveVersion(page, asked, 'Halter für Kamera.stl', stlCube(10)))
		const view = fileOf(page, 1)
		await expect(view.locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
		await expect(view.locator('.threedviewer-error')).toHaveCount(0)

		// Its size is the file's own to read, and in the unit chosen for the file
		await view.getByRole('button', { name: 'Model info' }).click()
		await expect(view.locator('.viewer-stats-panel')).toContainText('10.00')

		// Both would open the file as it is now
		await expect(view.getByRole('button', { name: 'Open in 3D Viewer' })).toHaveCount(0)
		await expect(view.getByRole('button', { name: 'Copy link to this view' })).toHaveCount(0)

		// Past the delay a thumbnail is stored after: a version's picture and numbers are not the file's
		await page.waitForTimeout(1500)
		expect(asked.filter((line) => line.includes('remote.php'))).toEqual([`GET ${DAV}`])
		expect(asked.filter((line) => /\/api\/file\//.test(line))).toEqual([])
		expect(asked.filter((line) => /^(POST|PUT) /.test(line))).toEqual([])
	})
}

test('an earlier version of a model with materials takes them from the file\'s folder', async ({ page }) => {
	const fixture = (name: string) => fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures', name))
	const looked: string[] = []
	const props = { davPath: '', source: DAV, filename: '/versions/alice/versions/123/1766000000', basename: 'December 17, 2025', fileid: undefined }
	await openInFilesViewer(page, server.url, [{ id: 9, name: 'version', body: '', props }], async () => {
		await serveVersion(page, [], 'triangle.obj', fixture('triangle.obj'), '/Models/Parts')
		await page.route(/\/api\/files\/find/, (route) => {
			looked.push(new URL(route.request().url()).searchParams.get('path') ?? '')
			return route.fulfill({ contentType: 'application/json', body: '{"id":77}' })
		})
		await page.route(/\/api\/file\/77$/, (route) => route.fulfill({ contentType: 'model/mtl', body: fixture('triangle.mtl') }))
	})

	await expect(fileOf(page, 9).locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
	expect(looked).toEqual(['Models/Parts/triangle.mtl'])
})
