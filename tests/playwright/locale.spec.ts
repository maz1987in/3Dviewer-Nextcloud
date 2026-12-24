/**
 * The viewer for someone whose Nextcloud is in German: what comes from the app's own tables
 * (lighting presets, units), months, and numbers with a decimal comma.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const GERMAN = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'l10n/de.json'), 'utf8')).translations
const MODEL = { id: 7801, name: 'cube.stl', body: stlCube(1250) }
const POINT = { x: 0, y: 0, z: 0 }

/** An STL of a box, whose three sides are different lengths */
const stlBox = (x: number, y: number, z: number) => stlCube(1)
	.replace(/vertex (\d) (\d) (\d)/g, (_, a, b, c) => `vertex ${a * x} ${b * y} ${c * z}`)

/** The page as Nextcloud serves it for a region, in a language of its own */
const inRegion = (page: Page, locale: string, language: string) => page.addInitScript(([region, lang]) => {
	const setLocale = () => {
		if (!document.documentElement) return void setTimeout(setLocale)
		document.documentElement.dataset.locale = region
		document.documentElement.lang = lang
	}
	setLocale()
}, [locale, language])

/** The page as Nextcloud serves it in German: its locale, and the app's translations */
async function inGerman(page: Page) {
	await inRegion(page, 'de_DE', 'de')
	await page.addInitScript((german) => {
		const w = window as any
		// What @nextcloud/l10n reads, and the page's own t() and n()
		w._oc_l10n_registry_translations = { threedviewer: german }
		w._oc_l10n_registry_plural_functions = { threedviewer: (count: number) => (count === 1 ? 0 : 1) }
		const fill = (text: string, vars: any = {}) => text.replace(/{(\w+)}/g, (all, key) => vars?.[key] ?? all)
		const t = (_app: string, text: string, vars?: object) => fill(german[text] ?? text, vars)
		const n = (_app: string, one: string, many: string, count: number, vars?: object) => fill((german[`_${one}_::_${many}_`] ?? [one, many])[count === 1 ? 0 : 1], vars).replace('%n', String(count))
		Object.defineProperty(w, 't', { get: () => t, set() {} })
		Object.defineProperty(w, 'n', { get: () => n, set() {} })
	}, GERMAN)
}

test('presets, units, months and a saved view are named in German', async ({ page }) => {
	await inGerman(page)
	const file = { id: 7802, name: 'teil.stl', path: 'teil.stl', folder_path: '', extension: 'stl', size: 2048, mtime: 1766000000 }
	await page.route('**/apps/threedviewer/api/files/list*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
		{ type: 'year', name: '2026', year: 2026, months: [
			{ type: 'month', name: 'December 2026', year: 2026, month: 12, files: [file] },
			{ type: 'month', name: 'March 2026', year: 2026, month: 3, files: [file] },
		] },
	]) }))
	const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice', openPanel: false })

	await page.getByRole('button', { name: GERMAN['Toggle tools panel'] }).click()
	await expect(page.locator('.slide-out-panel .preset-btn', { hasText: 'Dramatisch' })).toHaveCount(1)
	for (const english of ['Default', 'Outdoor', 'Dramatic', 'Flat']) {
		await expect(page.locator('.slide-out-panel').getByRole('button', { name: english, exact: true })).toHaveCount(0)
	}

	await page.locator('.slide-out-panel').getByRole('button', { name: GERMAN['Save View'] }).click()
	await expect(page.locator('.bookmark-list')).toContainText('Ansicht 1')

	await page.keyboard.press('s')
	await expect(page.locator('.stats-unit-select option').first()).toHaveText('Millimeter (mm)')
	await expect(page.locator('.stats-unit-select option').last()).not.toContainText('Units')

	await page.locator('.app-navigation').getByRole('link', { name: GERMAN['By Added Date'] }).click()
	await expect(page.locator('.folder-card')).toContainText('2 Monate')
	await page.locator('.folder-card').click()
	await expect(page.locator('.folder-card .folder-name')).toHaveText(['Dezember 2026', 'März 2026'])
	await page.locator('.folder-card').first().click()
	await expect(page.locator('.file-list-item, .file-card').first()).toBeVisible()
	await expect(page.locator('.file-browser')).toContainText('Dezember 2026')
	await expect(page.locator('.file-browser')).not.toContainText('December')
	expect(errors).toEqual([])
})

test('sizes, counts, measurements and dates are written the German way', async ({ page }) => {
	await inGerman(page)
	const measured = { id: 42, type: 'measurement', author: { uid: 'bob', displayName: 'Bob' }, createdAt: 1766000000, updatedAt: 1766000000, payload: { space: 'model', points: [POINT, { x: 250, y: 0, z: 0 }] } }
	const file = { id: 7802, name: 'teil.stl', path: 'teil.stl', folder_path: '', extension: 'stl', size: 1572864, mtime: 1766000000 }
	await page.route('**/apps/threedviewer/api/files/list*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ type: 'list', files: [file] }) }))
	const { errors } = await openViewer(page, server.url, { id: 7803, name: 'box.stl', body: stlBox(1235.5, 0.8, 250) }, { user: 'alice', notes: [measured], openPanel: false })

	await page.keyboard.press('s')
	const stats = page.locator('.model-stats-overlay')
	await expect(stats).toContainText('1.235,5 mm')
	await expect(stats).toContainText('0,800 mm')
	await expect(stats).toContainText('250,00 mm')
	expect((await stats.innerText()).match(/\d\.\d{1,2}(?!\d)/g)).toBeNull()

	await page.keyboard.press('m')
	await expect(page.locator('.measurement-distance')).toHaveText('250,000 mm')
	await expect(page.locator('.measurement-item .point-coords').first()).toContainText(';')

	await page.locator('.app-navigation').getByRole('link', { name: GERMAN['Favorites'] }).click()
	await expect(page.locator('.file-browser')).toContainText('1,5 MB')
	await expect(page.locator('.file-browser')).toContainText('17.12.2025')
	expect(errors).toEqual([])
})

test('a download in the light viewer counts its megabytes the German way', async ({ page }) => {
	await inGerman(page)
	await page.addInitScript(() => {
		const seen = new Set<string>()
		;(window as any).__details = seen
		new MutationObserver(() => document.querySelectorAll('.threedviewer-progress p').forEach((p) => seen.add(p.textContent!.trim())))
			.observe(document, { childList: true, subtree: true, characterData: true })
	})
	await openViewer(page, server.url, { id: 7804, name: 'cube.stl', body: stlCube(10) + '\n'.repeat(1.5 * 1024 * 1024) }, { user: null, publicToken: 'region', lite: true })
	const sizes = await page.evaluate(() => [...(window as any).__details].filter((text: string) => text.includes('MB')))
	expect(sizes.length).toBeGreaterThan(0)
	expect(sizes.at(-1)).toBe('1,5 MB / 1,5 MB')
	expect(sizes.join()).not.toContain('.')
})

test('with an Arabic region and an English interface, coordinates keep their order on screen, in the digits 0-9', async ({ page }) => {
	await inRegion(page, 'ar_OM', 'en')
	const measured = { id: 43, type: 'measurement', author: { uid: 'bob', displayName: 'Bob' }, createdAt: 1766000000, updatedAt: 1766000000, payload: { space: 'model', points: [{ x: -4, y: 3, z: 8 }, { x: 5, y: 30, z: -10 }] } }
	await openViewer(page, server.url, { id: 7805, name: 'box.stl', body: stlBox(10, 20, 30) }, { user: 'alice', notes: [measured], openPanel: false })

	/** An element's characters from left to right as they are drawn, without marks and spaces */
	const drawn = (selector: string) => page.locator(selector).first().evaluate((element) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
		const found: { x: number, char: string }[] = []
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			for (let i = 0; i < node.textContent!.length; i++) {
				const range = document.createRange()
				range.setStart(node, i)
				range.setEnd(node, i + 1)
				const { left, width } = range.getBoundingClientRect()
				if (width > 0) found.push({ x: left, char: node.textContent![i] })
			}
		}
		return found.sort((a, b) => a.x - b.x).map(({ char }) => char).join('').replace(/\s/g, '')
	})
	await page.keyboard.press('m')
	await expect(page.locator('.measurement-item .point-coords').first()).toBeVisible()
	const written = (await page.locator('.measurement-item .point-coords').first().textContent())!.replace(/[\s\u061c\u200e\u200f]/g, '')
	expect(written).toMatch(/^\(-\d+\.\d\d,-?\d+\.\d\d,-?\d+\.\d\d\)$/)
	expect(await drawn('.measurement-item .point-coords')).toBe(written)
	await page.keyboard.press('s')
	await expect(page.locator('.model-stats-overlay')).toBeVisible()
	expect(await page.locator('body').innerText()).not.toMatch(/[\u0660-\u0669]/)
})
