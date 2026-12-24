/**
 * The app's file browser from the keyboard alone: every folder, type, year, month and model
 * can be reached with Tab and opened with Enter, in the grid and in the list. They were plain
 * boxes with a click handler, so Tab went from the search field straight past them.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const file = (id: number, name: string, folder: string) => ({
	id, name, path: `${folder}/${name}`, folder_path: folder, extension: 'stl', size: 2048, mtime: 1766000000,
})
const BRACKET = file(9201, 'bracket.stl', 'Models')
const GEAR = file(9202, 'gear.stl', 'Models')
const PART = file(9203, 'part.stl', 'Models/Print')
const PRINT = { name: 'Print', path: 'Models/Print', files: [PART], children: [] }

/** The app with one model open, on a server with a few folders; the browser's view as saved */
async function openApp(page: Page, view: 'grid' | 'list') {
	const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
	// In this browser too: with the server's alone the list replaces the grid once that has answered,
	// perhaps between two keys, and takes the card with the focus away
	await page.addInitScript((mode) => localStorage.setItem('threedviewer:fileBrowserView', mode), view)
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill(json({ settings: { fileBrowser: { defaultView: view } } })))
	await page.route('**/apps/threedviewer/api/files/list*', (route) => {
		const query = new URL(route.request().url()).searchParams
		if (query.get('folder')) {
			return route.fulfill(json({ files: [BRACKET, GEAR], folders: [PRINT] }))
		}
		return route.fulfill(json({
			folders: { folders: [{ name: 'Models', path: 'Models', files: [BRACKET, GEAR], children: [PRINT] }], files: [] },
			type: [{ type: 'type', name: 'STL', extension: 'stl', files: [BRACKET, GEAR, PART] }],
			date: [{ type: 'year', name: '2026', year: 2026, months: [{ type: 'month', name: 'December 2026', year: 2026, month: 12, files: [BRACKET, GEAR, PART] }] }],
			favorites: { type: 'list', files: [GEAR] },
		}[query.get('sort') ?? '']))
	})
	await page.route(/\/api\/file\/920\d/, (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(10) }))
	const { errors } = await openViewer(page, server.url, { id: 9200, name: 'first.stl', body: stlCube(10) }, { user: 'alice', openPanel: false })
	return errors
}

/** Press Tab until the focus is on a card or row with this text, and say what it is */
async function tabTo(page: Page, text: string) {
	await expect(page.locator('.folder-card, .file-card, .file-list-item').filter({ hasText: text }).first()).toBeVisible()
	for (let i = 0; i < 40; i++) {
		await page.keyboard.press('Tab')
		const found = await page.evaluate((wanted) => {
			const el = document.activeElement
			return el?.closest('.file-grid, .file-list') && el.textContent?.includes(wanted)
				? { tag: el.tagName, href: el.getAttribute('href') }
				: null
		}, text)
		if (found) {
			return found
		}
	}
	return null
}

const sortBy = (page: Page, name: string) => page.locator('.app-navigation').getByRole('link', { name }).click()
const openFile = (page: Page) => page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.currentFileId)

for (const view of ['grid', 'list'] as const) {
	test(`folders and models open from the keyboard in the ${view}`, async ({ page }) => {
		const errors = await openApp(page, view)
		await sortBy(page, 'By Folders')
		expect(await tabTo(page, 'Models')).toMatchObject({ tag: 'BUTTON' })
		await page.keyboard.press('Enter')
		await expect(page.getByText('gear.stl')).toBeVisible()
		// What opened is said, and Tab goes on from there
		await expect(page.locator('.file-browser-header h2')).toBeFocused()

		expect(await tabTo(page, 'Print')).toMatchObject({ tag: 'BUTTON' })
		// A link of its own, so a model can be opened in another tab as well
		expect(await tabTo(page, 'bracket.stl')).toEqual({ tag: 'A', href: expect.stringMatching(/\/apps\/threedviewer\/f\/9201$/) })
		expect(await tabTo(page, 'gear.stl')).toMatchObject({ tag: 'A' })
		await page.keyboard.press('Enter')
		await expect.poll(() => openFile(page)).toBe(9202)
		await expect(page.locator('.three-viewer')).toBeVisible()
		expect(errors).toEqual([])
	})

	test(`types, years and months open from the keyboard in the ${view}`, async ({ page }) => {
		await openApp(page, view)
		await sortBy(page, 'By Type')
		expect(await tabTo(page, 'STL')).toMatchObject({ tag: 'BUTTON' })
		await page.keyboard.press('Space')
		expect(await tabTo(page, 'part.stl')).toMatchObject({ tag: 'A' })

		await sortBy(page, 'By Added Date')
		expect(await tabTo(page, '2026')).toMatchObject({ tag: 'BUTTON' })
		await page.keyboard.press('Enter')
		expect(await tabTo(page, 'December 2026')).toMatchObject({ tag: 'BUTTON' })
		await page.keyboard.press('Enter')
		expect(await tabTo(page, 'part.stl')).toMatchObject({ tag: 'A' })
	})

	test(`a search result opens from the keyboard in the ${view}`, async ({ page }) => {
		await openApp(page, view)
		await sortBy(page, 'By Folders')
		await page.locator('.filter-search-input').fill('part')
		expect(await tabTo(page, 'part.stl')).toMatchObject({ tag: 'A' })
		await page.keyboard.press('Enter')
		await expect.poll(() => openFile(page)).toBe(9203)
	})
}

test('the arrow keys, Home and End go through the rows of the list, folders too', async ({ page }) => {
	await openApp(page, 'list')
	await sortBy(page, 'By Folders')
	await tabTo(page, 'Models')
	await page.keyboard.press('Enter')
	await tabTo(page, 'Print')

	const focused = () => page.evaluate(() => document.activeElement?.textContent ?? '')
	for (const [key, text] of [['ArrowDown', 'bracket.stl'], ['ArrowDown', 'gear.stl'], ['ArrowDown', 'Print'], ['ArrowUp', 'gear.stl'], ['Home', 'Print'], ['End', 'gear.stl']]) {
		await page.keyboard.press(key)
		expect(await focused(), key).toContain(text)
	}
})

test('a mesh in Model Statistics is picked and let go from the keyboard', async ({ page }) => {
	await openViewer(page, server.url, { id: 9210, name: 'two-walls.ifc', body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/two-walls.ifc')) }, { user: 'alice', openPanel: false })
	await page.keyboard.press('s')
	const rows = page.locator('.per-mesh-list').getByRole('button')
	await expect(rows).toHaveCount(3)

	const onRow = () => page.evaluate(() => Boolean(document.activeElement?.closest('.per-mesh-list')))
	for (let i = 0; i < 60 && !await onRow(); i++) {
		await page.keyboard.press('Tab')
	}
	await expect(rows.first()).toBeFocused()
	await page.keyboard.press('Enter')
	await expect(rows.first()).toHaveAttribute('aria-pressed', 'true')
	await expect(page.locator('.stats-selected-row')).toBeVisible()
	// Picked and focused: the ring is stronger than the picked row's own outline
	const ring = () => rows.first().evaluate((el) => {
		const { outlineWidth, outlineColor } = getComputedStyle(el)
		return [outlineWidth, outlineColor === getComputedStyle(el.querySelector('.per-mesh-name')!).color]
	})
	expect(await ring()).toEqual(['2px', true])
	await page.keyboard.press('Enter')
	await expect(rows.first()).toHaveAttribute('aria-pressed', 'false')
	await expect(page.locator('.stats-selected-row')).toHaveCount(0)
})

test('a model opened with Ctrl or the middle button leaves this page as it is', async ({ page }) => {
	await openApp(page, 'grid')
	await sortBy(page, 'Favorites')
	const card = page.locator('.file-card', { hasText: 'gear.stl' })
	const [opened] = await Promise.all([page.context().waitForEvent('page'), card.click({ button: 'middle' })])
	expect(opened.url()).toMatch(/\/apps\/threedviewer\/f\/9202$/)
	await opened.close()
	await expect(card).toBeVisible()

	await card.click()
	await expect.poll(() => openFile(page)).toBe(9202)
})
