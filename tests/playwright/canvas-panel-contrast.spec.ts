/**
 * Every text in the cards over the canvas can be read, in the light theme and the dark one.
 * These cards are the opposite of the theme, so a page colour on one of them is nearly its
 * own background: the file unit's notes, the measuring mode not chosen and "Show all" were.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const fixture = (name: string) => fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures', name))

// Nextcloud 34's own, which the page's tokens take; `scene` is what the cards lie on at worst
const THEMES = {
	light: {
		scene: [255, 255, 255],
		css: '--color-main-background: #fff; --color-main-text: #222; --color-text-maxcontrast: #6b6b6b; --color-primary-element: #00679e; --color-primary-element-text: #fff; --color-primary-element-light: #e5eff5; --color-primary-element-light-hover: #dbe4ea; --color-primary-element-light-text: #00293f; --color-border: #ededed; --color-border-dark: #dbdbdb;',
	},
	dark: {
		scene: [24, 24, 24],
		css: '--color-main-background: #181818; --color-main-text: #ebebeb; --color-text-maxcontrast: #999; --color-primary-element: #0091f2; --color-primary-element-text: #000; --color-primary-element-light: #17232c; --color-primary-element-light-hover: #273540; --color-primary-element-light-text: #99d3f9; --color-border: #292929; --color-border-dark: #3b3b3b;',
	},
}
type Theme = keyof typeof THEMES

/** The page in Nextcloud's light or dark theme, with its rules for every button */
async function inTheme(page: Page, theme: Theme) {
	await page.addInitScript(([css, attribute]) => {
		const apply = () => {
			if (!document.body) {
				return void setTimeout(apply)
			}
			const style = document.createElement('style')
			style.textContent = `:root { ${css} }
				button:not(.button-vue, [class^="vs__"]) { color: var(--color-primary-element-light-text); background-color: var(--color-primary-element-light); border: none; }
				button:not(.button-vue, [class^="vs__"]):hover, button:not(.button-vue, [class^="vs__"]):focus { background-color: var(--color-primary-element-light-hover); }`
			document.head.prepend(style)
			document.body.setAttribute(attribute, '')
		}
		apply()
	}, [THEMES[theme].css, theme === 'dark' ? 'data-theme-dark' : 'data-theme-light'])
}

/** The texts in a card under 4.5:1, each with its contrast; `count` is how many were read */
async function faintTexts(page: Page, card: string, theme: Theme, atLeast = 5) {
	// A change of colour is animated
	await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' })
	const result = await page.locator(card).evaluate((root, scene) => {
		const parse = (colour: string) => {
			const [r, g, b, a = 1] = colour.match(/[\d.]+/g)!.map(Number)
			return { rgb: [r, g, b], a }
		}
		const over = (top: number[], a: number, below: number[]) => top.map((v, i) => v * a + below[i] * (1 - a))
		const luminance = (rgb: number[]) => {
			const [r, g, b] = rgb.map((v) => v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
			return 0.2126 * r + 0.7152 * g + 0.0722 * b
		}
		/** What is behind an element's text, and the text's opacity in all */
		const behind = (el: Element) => {
			const chain: Element[] = []
			for (let at: Element | null = el; at; at = at === root ? null : at.parentElement) {
				chain.unshift(at)
			}
			let opacity = 1
			let surface = scene
			for (const at of chain) {
				const style = getComputedStyle(at)
				opacity *= Number(style.opacity)
				const { rgb, a } = parse(style.backgroundColor)
				surface = over(rgb, a * opacity, surface)
			}
			return { opacity, surface }
		}
		const ratio = (el: Element) => {
			const { opacity, surface } = behind(el)
			const { rgb, a } = parse(getComputedStyle(el).color)
			const [hi, lo] = [luminance(over(rgb, a * opacity, surface)), luminance(surface)].sort((x, y) => y - x)
			return (hi + 0.05) / (lo + 0.05)
		}
		const faint: string[] = []
		let count = 0
		for (const el of [root, ...root.querySelectorAll('*')]) {
			const field = /^(SELECT|INPUT)$/.test(el.tagName) && !/^(checkbox|range|file)$/.test((el as HTMLInputElement).type)
			const text = field ? (el as HTMLInputElement).value : [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
			// A list's options are drawn by the platform; something disabled may be faint
			if (!text || el.tagName === 'OPTION' || el.closest(':disabled') || !el.getClientRects().length) {
				continue
			}
			count++
			const value = ratio(el)
			if (value < 4.5) {
				faint.push(`${text.replace(/\s+/g, ' ').slice(0, 60)} (${el.className || el.tagName}) ${value.toFixed(2)}`)
			}
		}
		return { count, faint }
	}, THEMES[theme].scene)
	expect(result.count).toBeGreaterThanOrEqual(atLeast)
	return result.faint
}

const POINT = { x: 0, y: 0, z: 0 }
const NOTES = [
	{ id: 41, type: 'annotation', author: { uid: 'bob', displayName: 'Bob' }, payload: { space: 'model', point: POINT, text: 'Corner' }, replies: [{ id: 1, author: { uid: 'bob', displayName: 'Bob' }, text: 'Seen', createdAt: 1766000000 }] },
	{ id: 42, type: 'measurement', author: { uid: 'bob', displayName: 'Bob' }, payload: { space: 'model', points: [POINT, { x: 10, y: 0, z: 0 }] } },
]

for (const theme of ['light', 'dark'] as const) {
	test(`Print check, Measurements and Annotations can be read in the ${theme} theme`, async ({ page }) => {
		await inTheme(page, theme)
		await openViewer(page, server.url, { id: 7701, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', notes: NOTES })
		await expect(page.locator(`body.theme--${theme}`)).toHaveCount(1)

		await page.getByRole('button', { name: /^Print check/ }).click()
		await expect(page.locator('.print-check-card .file-unit-note').first()).toBeVisible()
		await expect(page.locator('.print-check-card')).toContainText('Saved with the file for everyone who can open it')
		expect(await faintTexts(page, '.print-check-card', theme)).toEqual([])

		await page.keyboard.press('m')
		await expect(page.locator('.measurement-overlay .measurement-item')).toHaveCount(1)
		expect(await faintTexts(page, '.measurement-overlay', theme)).toEqual([])
		// Under the pointer Nextcloud tints every button in the page's colours
		await page.locator('.measurement-mode button', { hasText: 'Angle' }).hover()
		expect(await faintTexts(page, '.measurement-overlay', theme)).toEqual([])

		await page.locator('.measurement-overlay .canvas-panel-close').click()
		await page.getByRole('button', { name: /^Annotat/ }).first().click()
		await expect(page.locator('.annotation-overlay .annotation-item')).toHaveCount(1)
		expect(await faintTexts(page, '.annotation-overlay', theme)).toEqual([])
	})

	test(`Model Statistics can be read in the ${theme} theme, with one mesh picked`, async ({ page }) => {
		await inTheme(page, theme)
		await openViewer(page, server.url, { id: 7702, name: 'two-walls.ifc', body: fixture('two-walls.ifc') }, { user: 'alice', openPanel: false })
		await page.keyboard.press('s')
		await page.locator('.per-mesh-item').first().click()
		await expect(page.locator('.stats-link-btn')).toBeVisible()
		expect(await faintTexts(page, '.model-stats-overlay', theme)).toEqual([])
		await page.locator('.stats-link-btn').hover()
		expect(await faintTexts(page, '.model-stats-overlay', theme)).toEqual([])
	})

	test(`Scene Diff can be read in the ${theme} theme, with the key to the changes`, async ({ page }) => {
		await inTheme(page, theme)
		await page.route('**/remote.php/dav/versions/**', (route) => route.fulfill(route.request().method() === 'PROPFIND'
			? { status: 207, contentType: 'application/xml; charset=utf-8', body: fixture('versions/owner-two-versions.xml') }
			: { status: 200, contentType: 'application/octet-stream', body: stlCube(20) }))
		await openViewer(page, server.url, { id: 5151, name: 'cube.stl', body: stlCube(10) })
		await page.getByRole('button', { name: 'Compare with earlier version' }).click()
		await page.locator('.version-row').first().click()
		await expect(page.locator('.comparison-diff-overlay')).toBeVisible()
		await page.locator('.comparison-btn', { hasText: 'Changes' }).click()
		await expect(page.locator('.diff-changes-key')).toBeVisible({ timeout: 20000 })
		expect(await faintTexts(page, '.comparison-diff-overlay', theme)).toEqual([])
	})

	test(`what Compare is loading can be read in the ${theme} theme`, async ({ page }) => {
		await inTheme(page, theme)
		// The version's download is never answered
		await page.route('**/remote.php/dav/versions/**', (route) => route.request().method() === 'PROPFIND'
			? route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: fixture('versions/owner-two-versions.xml') })
			: undefined)
		await openViewer(page, server.url, { id: 5151, name: 'cube.stl', body: stlCube(10) })
		await page.getByRole('button', { name: 'Compare with earlier version' }).click()
		await page.locator('.version-row').first().click()
		await expect(page.locator('.comparison-loading')).toBeVisible()
		expect(await faintTexts(page, '.comparison-loading', theme, 2)).toEqual([])
	})
}
