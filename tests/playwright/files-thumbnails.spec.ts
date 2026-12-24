/**
 * Thumbnails made while browsing Files, with the built app, the real worker and the event
 * bus the Files app announces its changes on. The list is a stand-in for the Files app's,
 * with the attributes and classes the app reads.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, stlCube } from './helpers/viewerServer'

type ListedFile = { name: string, etag: string, body: string, hasThumbnail?: boolean, serverDraws?: boolean }

let server: Awaited<ReturnType<typeof startServer>>
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/**
 * Show a folder in a stand-in for the Files app.
 * @param page - the page
 * @param files - the folder's files by id; a test may change them, as a server's would
 * @return what the app downloaded and uploaded, in order
 */
async function openFolder(page: Page, files: Record<number, ListedFile>) {
	const downloaded: number[] = []
	const uploaded: string[] = []
	await page.route('**/apps/threedviewer/api/thumbnails/status*', (route) => {
		const ids = new URL(route.request().url()).searchParams.get('ids')!.split(',')
		const answer = Object.fromEntries(ids.filter((id) => files[+id]).map((id) => {
			const { name, etag, body, hasThumbnail = false, serverDraws = false } = files[+id]
			return [id, { name, dir: '/', size: body.length, etag, canEdit: true, hasThumbnail, serverDraws, hasStats: true, companions: 'any' }]
		}))
		return route.fulfill({ json: { files: answer } })
	})
	await page.route('**/apps/threedviewer/api/file/*', (route) => {
		const id = +new URL(route.request().url()).pathname.split('/').pop()!
		downloaded.push(id)
		return route.fulfill({ contentType: 'application/octet-stream', body: files[id].body })
	})
	// How a companion is looked for, by its path
	await page.route('**/apps/threedviewer/api/files/find*', (route) => {
		const name = new URL(route.request().url()).searchParams.get('path')
		const found = Object.entries(files).find(([, file]) => file.name === name)
		return found
			? route.fulfill({ json: { id: +found[0], name, size: found[1].body.length } })
			: route.fulfill({ status: 404, json: {} })
	})
	await page.route('**/apps/threedviewer/api/thumbnail/*', (route) => {
		const url = new URL(route.request().url())
		uploaded.push(`${url.pathname.split('/').pop()}:${url.searchParams.get('etag')}`)
		return route.fulfill({ status: 201, json: { status: 'stored' } })
	})
	await page.route('**/apps/threedviewer/settings*', (route) => route.fulfill({ json: { settings: {} } }))
	const rows = Object.entries(files).map(([id, { name }]) => `<tr data-cy-files-list-row data-cy-files-list-row-fileid="${id}" data-cy-files-list-row-name="${name}">
		<td><span class="files-list__row-icon"><span class="files-list__row-icon-preview-container">icon</span></span></td><td>${name}</td></tr>`).join('')
	await page.route(/\/apps\/files\/files\?/, (route) => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html><html><head data-user="alice" data-user-displayname="alice" data-requesttoken="t"><meta charset="utf-8">
			<style>.files-list__row-icon { display: block; width: 96px; height: 96px }</style></head><body><table>${rows}</table>
			<script>
				window._oc_webroot = ''
				window.OC = { config: { version: 'test' }, webroot: '', requestToken: 't', filePath: function (_app, type, file) { return '/' + (type ? type + '/' : '') + file } }
				window._oc_config = { session_lifetime: 0 }
			</script>
			<script type="module" src="/js/threedviewer-main.mjs"></script></body></html>`,
	}))
	await page.goto(`${server.url}index.php/apps/files/files?dir=/`)
	return { downloaded, uploaded }
}

const picture = (page: Page, id: number) => page.locator(`[data-cy-files-list-row-fileid="${id}"] img.threedviewer-thumbnail`)

const LFS_POINTER = 'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a2146\nsize 12345\n'

test('three files that hold no model in a row do not keep the next from its thumbnail', async ({ page }) => {
	const { downloaded } = await openFolder(page, {
		1: { name: 'a.stl', etag: 'a', body: LFS_POINTER },
		2: { name: 'b.off', etag: 'b', body: 'OFF\n0 0 0\n' },
		3: { name: 'c.obj', etag: 'c', body: '# nothing\n' },
		4: { name: 'cube.stl', etag: 'd', body: stlCube(10) },
	})

	await expect(picture(page, 4)).toBeVisible({ timeout: 40000 })
	expect(downloaded).toEqual([1, 2, 3, 4])
})

test('three OpenSCAD designs in a row that include a file that is not there do not either', async ({ page }) => {
	test.setTimeout(90000)
	const { downloaded, uploaded } = await openFolder(page, {
		1: { name: 'a.scad', etag: 'a', body: 'include <x1.scad>\ncube(5);' },
		2: { name: 'b.scad', etag: 'b', body: 'use <x2.scad>\npart();' },
		3: { name: 'c.scad', etag: 'c', body: 'include <x3.scad>\nassert(size > 1);\ncube(size);' },
		4: { name: 'cube.stl', etag: 'd', body: stlCube(10) },
	})

	await expect(picture(page, 4)).toBeVisible({ timeout: 80000 })
	expect(downloaded).toEqual([1, 2, 3, 4])
	expect(uploaded).toEqual(['4:d'])
	const skips = await page.evaluate(() => JSON.parse(localStorage.getItem('threedviewer:thumbnailSkips')!))
	// Each for a while only, as the file may still be uploading
	expect(Object.values(skips).map((skip: any) => skip.tries)).toEqual([1, 1, 1])
})

test('an OpenSCAD design gets its picture once the file it includes is uploaded', async ({ page }) => {
	test.setTimeout(90000)
	const files: Record<number, ListedFile> = { 1: { name: 'a.scad', etag: 'a', body: 'include <part.scad>\npart();' } }
	const { uploaded } = await openFolder(page, files)
	await page.waitForFunction(() => localStorage.getItem('threedviewer:thumbnailSkips') !== null, null, { timeout: 40000 })

	files[2] = { name: 'part.scad', etag: 'p', body: 'module part() { cube([10, 20, 30]); }' }
	await page.evaluate(() => (window as any)._nc_event_bus.emit('files:node:created', { fileid: 2, basename: 'part.scad', attributes: { etag: 'p' } }))

	await expect(picture(page, 1)).toBeVisible({ timeout: 40000 })
	expect(uploaded).toEqual(['1:a'])
})

test('a model replaced in the open folder gets the picture of its new version', async ({ page }) => {
	const files: Record<number, ListedFile> = { 4: { name: 'part.stl', etag: 'one', body: stlCube(10) } }
	const { uploaded } = await openFolder(page, files)
	await expect(picture(page, 4)).toBeVisible({ timeout: 40000 })
	const before = await picture(page, 4).getAttribute('src')

	files[4] = { name: 'part.stl', etag: 'two', body: stlCube(10).replaceAll('10 10 10', '10 10 40') }
	await page.evaluate(() => (window as any)._nc_event_bus.emit('files:node:created', { fileid: 4, basename: 'part.stl', attributes: { etag: 'two' } }))

	await expect(picture(page, 4)).toHaveAttribute('src', /^blob:/, { timeout: 40000 })
	await expect.poll(() => uploaded, { timeout: 40000 }).toEqual(['4:one', '4:two'])
	await expect(picture(page, 4)).not.toHaveAttribute('src', before!)
	await expect(picture(page, 4)).toBeVisible()
})

test('what the server may draw is left to last', async ({ page }) => {
	const { downloaded } = await openFolder(page, {
		1: { name: 'a.stl', etag: 'a', body: stlCube(1), serverDraws: true },
		2: { name: 'b.stl', etag: 'b', body: stlCube(1), serverDraws: true },
		3: { name: 'c.off', etag: 'c', body: 'OFF\n4 4 0\n0 0 0\n1 0 0\n0 1 0\n0 0 1\n3 0 2 1\n3 0 1 3\n3 1 2 3\n3 0 3 2\n' },
	})

	await expect(picture(page, 2)).toBeVisible({ timeout: 40000 })
	expect(downloaded).toEqual([3, 1, 2])
})
