/**
 * The Tools panel of the light viewer, as a visitor with a public link has it: measuring, the
 * cross-section and the parts, none of which sends anything.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { fileOf, openInFilesViewer, showFile } from './helpers/filesViewerHost'
import { startServer, openViewer, stlCube, PROJECT_ROOT, type Viewer, type ViewerModel } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const visitor = (id: number, more: Viewer = {}): Viewer => ({ user: null, publicToken: `tok${id}`, lite: true, ...more })
const cube = (id: number): ViewerModel => ({ id, name: 'cube.stl', body: stlCube(10) })
const fixture = (id: number, name: string): ViewerModel => ({ id, name, body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests', 'fixtures', name)) })
const toolsButton = (page: Page) => page.locator('.viewer-bottom-actions').getByRole('button', { name: 'Tools' })
const panel = (page: Page) => page.locator('#viewer-tools-panel')
// A production build keeps no app instance, so through the root vnode Vue leaves on the container
const instance = "document.querySelector('#threedviewer-public, #threedviewer-embed')._vnode.component.subTree.component.proxy"

/** Click a point of the model, given in the file's coordinates */
async function clickModel(page: Page, point: number[]) {
	const at = await page.evaluate(`(() => { const v = ${instance}; const c = v.camera; c.updateMatrixWorld(); const p = v.linkModel.localToWorld(c.position.clone().set(${point.join(',')})).project(c); const r = v.$refs.canvas.getBoundingClientRect(); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height } })()`) as { x: number, y: number }
	await page.mouse.click(at.x, at.y)
}

test('a visitor measures an edge, and nothing is sent or loaded before it is asked for', async ({ page }) => {
	const written: string[] = []
	const scripts: string[] = []
	page.on('request', (request) => {
		if (request.method() !== 'GET') written.push(`${request.method()} ${request.url()}`)
		if (/lightTools|LightTools/.test(request.url())) scripts.push(request.url())
	})
	const { errors } = await openViewer(page, server.url, cube(8101), visitor(8101))
	expect(scripts).toEqual([])
	await toolsButton(page).click()
	await expect(panel(page)).toBeVisible()
	expect(scripts.length).toBeGreaterThan(0)
	// One solid has no parts to list
	await expect(panel(page).getByRole('button', { name: 'Parts' })).toHaveCount(0)

	// Nextcloud draws the list's arrow, and leaves it at the top left, over the unit
	const arrow = () => panel(page).getByRole('combobox', { name: 'Display unit' }).evaluate((list) => getComputedStyle(list).backgroundPosition)
	expect(await arrow()).toBe('calc(100% - 10px) 50%')
	await page.evaluate(() => { document.documentElement.dir = 'rtl' })
	expect(await arrow()).toBe('10px 50%')
	await page.evaluate(() => { document.documentElement.dir = 'ltr' })

	await clickModel(page, [0.1, 9.9, 10])
	await clickModel(page, [9.9, 9.9, 10])
	await expect(panel(page).getByRole('listitem')).toContainText('10.000 mm')
	await expect(panel(page)).toContainText('aren’t saved')

	await panel(page).getByRole('button', { name: 'Close panel' }).click()
	await expect(panel(page)).toHaveCount(0)
	await expect(toolsButton(page)).toBeFocused()
	await clickModel(page, [5, 5, 10])
	await toolsButton(page).click()
	await expect(panel(page).getByRole('listitem')).toHaveCount(1)
	await panel(page).getByRole('button', { name: 'Clear all' }).click()
	await expect(panel(page).getByRole('listitem')).toHaveCount(0)
	expect(written).toEqual([])
	expect(errors).toEqual([])
})

test('a cut is made, said with the panel closed, and kept by a copied link', async ({ page, context, browser }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	await openViewer(page, server.url, cube(8102), visitor(8102))
	await toolsButton(page).click()
	await panel(page).getByRole('button', { name: 'Cross-Section' }).click()
	await panel(page).getByRole('switch', { name: 'Cross-Section' }).click()
	await panel(page).getByRole('button', { name: 'X', exact: true }).click()
	const slider = panel(page).getByRole('slider', { name: 'Position' })
	await slider.focus()
	await page.keyboard.press('ArrowRight')
	await expect(slider).toHaveValue('0.01')
	const note = page.locator('.viewer-cut-note')
	await expect(note).toBeHidden()

	await page.keyboard.press('Escape')
	await expect(panel(page)).toHaveCount(0)
	await expect(note).toBeVisible()
	await page.getByRole('button', { name: 'Copy link to this view' }).click()
	const link = await page.evaluate(() => navigator.clipboard.readText())

	const other = await browser.newPage()
	await openViewer(other, server.url, cube(8102), visitor(8102, { query: new URL(link).search.slice(1).replace(/^page=[^&]*&/, '') }))
	const planes = (on: Page) => on.evaluate(`${instance}.renderer.clippingPlanes.map((p) => [...p.normal.toArray(), +p.constant.toFixed(4)])`)
	await expect(other.locator('.viewer-cut-note')).toBeVisible()
	expect(await planes(other)).toEqual(await planes(page))
	await other.locator('.viewer-cut-note').getByRole('button', { name: 'Remove cut' }).click()
	await expect(other.locator('.viewer-cut-note')).toHaveCount(0)
	expect(await planes(other)).toEqual([])
	await other.close()
})

test('an IFC model lists its elements by name, and hides one', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, fixture(8103, 'two-walls.ifc'), visitor(8103))
	await toolsButton(page).click()
	await panel(page).getByRole('button', { name: 'Parts' }).click()
	const tree = panel(page).getByRole('tree')
	await expect(tree).toBeVisible({ timeout: 20000 })
	await panel(page).getByRole('searchbox').fill('wall')
	const rows = tree.getByRole('treeitem')
	await expect(rows.first()).toBeVisible()
	await rows.first().click()
	await panel(page).getByRole('button', { name: 'Hide', exact: true }).click()
	await expect(rows.first()).toHaveAttribute('aria-label', /hidden/)
	await panel(page).getByRole('button', { name: 'Close panel' }).click()
	await expect(page.locator('.viewer-parts-note')).toContainText('Some parts are hidden')
	await page.locator('.viewer-parts-note').getByRole('button', { name: 'Show all' }).click()
	await expect(page.locator('.viewer-parts-note')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('shares its place with Model info: opening one closes the other', async ({ page }) => {
	await openViewer(page, server.url, cube(8104), visitor(8104))
	await page.getByRole('button', { name: 'Model info' }).click()
	await toolsButton(page).click()
	await expect(panel(page)).toBeVisible()
	await expect(page.locator('#viewer-stats-panel')).toHaveCount(0)
	await page.getByRole('button', { name: 'Model info' }).click()
	await expect(panel(page)).toHaveCount(0)
})

test('Customize, Model info and Tools close one another', async ({ page }) => {
	await openViewer(page, server.url, { id: 8107, name: 'box.scad', body: 'width = 10; // [5:20]\ncube([width, 10, 10]);' }, visitor(8107))
	const button = (name: string) => page.locator('.viewer-bottom-actions').getByRole('button', { name })
	const open = { Customize: page.locator('#viewer-design-panel'), 'Model info': page.locator('.viewer-stats-panel'), Tools: panel(page) }
	for (const name of ['Customize', 'Model info', 'Tools', 'Customize', 'Tools', 'Model info'] as const) {
		if (await button(name).getAttribute('aria-expanded') !== 'true') await button(name).click()
		for (const [other, at] of Object.entries(open)) await expect(at).toBeVisible({ visible: other === name })
	}
})

test('a Collada scene without a name opens', async ({ page }) => {
	const body = `<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><up_axis>Y_UP</up_axis></asset>
		<library_geometries><geometry id="g"><mesh><source id="p"><float_array id="pa" count="9">0 0 0 1 0 0 0 1 0</float_array><technique_common><accessor source="#pa" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
		<vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="1"><input semantic="VERTEX" source="#v" offset="0"/><p>0 1 2</p></triangles></mesh></geometry></library_geometries>
		<library_visual_scenes><visual_scene id="s"><node id="n"><instance_geometry url="#g"/></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>`
	await openViewer(page, server.url, { id: 8108, name: 'part.dae', body }, visitor(8108))
	await expect(toolsButton(page)).toBeVisible()
	await expect(page.locator('.threedviewer-error')).toHaveCount(0)
})

test('on a phone the panel leaves the model in view above it', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 780 })
	await openViewer(page, server.url, cube(8105), visitor(8105))
	await toolsButton(page).click()
	const box = (await panel(page).boundingBox())!
	expect(box.x).toBeGreaterThanOrEqual(0)
	expect(box.x + box.width).toBeLessThanOrEqual(390)
	expect(box.y).toBeGreaterThan(780 * 0.4)
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

	// Narrower, or in a language with longer words, the buttons take two rows
	const actions = page.locator('.viewer-bottom-actions')
	const oneRow = (await actions.boundingBox())!.height
	await page.setViewportSize({ width: 200, height: 780 })
	await expect.poll(async () => (await actions.boundingBox())!.height).toBeGreaterThan(oneRow)
	await expect.poll(async () => {
		const above = (await panel(page).boundingBox())!
		return (await actions.boundingBox())!.y - above.y - above.height
	}).toBeGreaterThanOrEqual(0)
})

test('a frame on another site has no tools, and still shows a cut a link gives it', async ({ page }) => {
	const view = { c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 }, k: { m: 'p', a: 'x', s: 0, f: 0 } }
	const query = `view=1.${Buffer.from(JSON.stringify(view)).toString('base64url')}`
	await openViewer(page, server.url, cube(8106), { user: null, publicToken: 'tok8106', embed: { shareUrl: 'https://cloud.test/s/tok8106', downloadUrl: null }, query })
	await expect(page.locator('.viewer-cut-note')).toBeVisible()
	expect(await page.evaluate(`${instance}.renderer.clippingPlanes.length`)).toBe(1)
	await expect(toolsButton(page)).toHaveCount(0)
})

test("in Files, keys pressed in the panel don't change or close the file, and another file starts without the tools", async ({ page }) => {
	await openInFilesViewer(page, server.url, [1, 2].map((id) => ({ id, name: `cube-${id}.stl`, body: stlCube(10) })))
	const first = fileOf(page, 1)
	await first.getByRole('button', { name: 'Tools' }).click({ timeout: 20000 })
	const tools = first.locator('#viewer-tools-panel')
	await tools.getByRole('button', { name: 'Cross-Section' }).click()
	await tools.getByRole('switch', { name: 'Cross-Section' }).click()
	await page.evaluate(() => {
		(window as any).__keys = []
		// Where Nextcloud's viewer listens
		window.addEventListener('keydown', (event) => (window as any).__keys.push(event.key))
	})
	await tools.getByRole('slider', { name: 'Position' }).focus()
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('Escape')
	await expect(tools).toHaveCount(0)
	expect(await page.evaluate(() => (window as any).__keys)).toEqual([])
	await expect(first.locator('.viewer-cut-note')).toBeVisible()

	await showFile(page, 2)
	await expect(fileOf(page, 2).getByRole('button', { name: 'Tools' })).toHaveAttribute('aria-expanded', 'false', { timeout: 20000 })
	await expect(fileOf(page, 2).locator('.viewer-cut-note')).toHaveCount(0)
	await showFile(page, 1)
	await expect(first.locator('.viewer-cut-note')).toHaveCount(0)
})
