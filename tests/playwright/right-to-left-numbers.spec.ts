/**
 * Numbers on a right-to-left page (Arabic): a point reads (x, y, z) from left to right, a size
 * width first, and a difference has its sign before it.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'
import { nextcloudPage } from './helpers/nextcloudPage'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** An STL of a box, whose three sides are different lengths */
const stlBox = (x: number, y: number, z: number) => stlCube(1)
	.replace(/vertex (\d) (\d) (\d)/g, (_, a, b, c) => `vertex ${a * x} ${b * y} ${c * z}`)
const author = { uid: 'bob', displayName: 'Bob' }
const note = (id: number, type: string, payload: object) => ({ id, type, author, createdAt: 1766000000, updatedAt: 1766000000, payload: { space: 'model', ...payload } })

/** An element's characters from left to right as they are drawn, without marks and spaces */
const drawn = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => {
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
const written = async (page: Page, selector: string) => (await page.locator(selector).first().textContent())!.replace(/[\s\u061c\u200e\u200f]/g, '')

test('coordinates of notes and measurements keep x, y, z in order', async ({ page }) => {
	await nextcloudPage(page, { rtl: true })
	const { errors } = await openViewer(page, server.url, { id: 7901, name: 'box.stl', body: stlBox(10, 20, 30) }, {
		user: 'alice',
		notes: [note(1, 'measurement', { points: [{ x: -4, y: 3, z: 8 }, { x: 5, y: 30, z: -10 }] }), note(2, 'annotation', { text: 'Here', point: { x: 1, y: 2, z: 3 } })],
	})

	await page.keyboard.press('m')
	await expect(page.locator('.measurement-item .point-coords').first()).toBeVisible()
	expect(await written(page, '.measurement-item .point-coords')).toMatch(/^\(-?\d+\.\d\d,-?\d+\.\d\d,-?\d+\.\d\d\)$/)
	expect(await drawn(page, '.measurement-item .point-coords')).toBe(await written(page, '.measurement-item .point-coords'))

	await page.locator('.measurement-overlay .canvas-panel-close').click()
	await page.getByRole('button', { name: /^Annotat/ }).first().click()
	await expect(page.locator('.annotation-item .point-coords').first()).toBeVisible()
	expect(await drawn(page, '.annotation-item .point-coords')).toBe(await written(page, '.annotation-item .point-coords'))
	expect(errors).toEqual([])
})

test('the light viewer writes a size width first', async ({ page }) => {
	await nextcloudPage(page, { rtl: true })
	await openViewer(page, server.url, { id: 7902, name: 'box.stl', body: stlBox(10, 20, 30) }, { user: null, publicToken: 'rtl', lite: true })
	await page.getByRole('button', { name: 'Model info' }).click()

	const size = '.stats-row:has(.stats-label:text-is("Size")) .stats-value'
	await expect(page.locator(size)).toContainText('×')
	expect(await written(page, size)).toBe('10.00×20.00×30.00mm')
	expect(await drawn(page, size)).toBe('10.00×20.00×30.00mm')
})

test('a difference in Compare has its sign before it', async ({ page }) => {
	await nextcloudPage(page, { rtl: true })
	const versions = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/versions/owner-two-versions.xml'), 'utf8')
	await page.route('**/remote.php/dav/versions/**', (route) => route.request().method() === 'PROPFIND'
		? route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: versions })
		: route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlBox(12, 20, 25) }))
	await openViewer(page, server.url, { id: 5151, name: 'box.stl', body: stlBox(10, 20, 30) }, { user: 'alice' })
	await page.getByRole('button', { name: 'Compare with earlier version' }).click()
	await page.locator('.version-row').first().click()

	const delta = (row: string) => `.diff-table tr:has(td:text-is("${row}")) .diff-col-delta`
	await expect(page.locator(delta('BBox X'))).toContainText('2.00', { timeout: 30000 })
	const signs = [await drawn(page, delta('BBox X')), await drawn(page, delta('BBox Y')), await drawn(page, delta('BBox Z'))]
	expect(signs).toEqual([expect.stringMatching(/^[+-]2\.00mm$/), expect.stringMatching(/^[+-]5\.00mm$/), '0.00mm'])
})
