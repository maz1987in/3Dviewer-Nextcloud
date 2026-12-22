/**
 * DXF drawings through the whole viewer: seen from the front, measured corner to corner in
 * the file's unit, their layers in Parts, and the tools that need a surface off. What is
 * read from a file is pinned in `tests/unit/drawings/`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { PROJECT_ROOT, startServer, openViewer } from './helpers/viewerServer'

const fixture = (name: string) => fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/drawings', name))
const PLATE = { id: 8801, name: 'plate.dxf', body: fixture('plate.dxf') }

/** A rectangle, 100 high, naming this unit (4 is mm, 0 none), and these entities in it. */
function rectangle(unit: number, inside: string[] = []) {
	const corners = [[0, 0], [40, 0], [40, 100], [0, 100]]
	const lines = corners.map(([x, y], i) => {
		const [x2, y2] = corners[(i + 1) % 4]
		return ['0', 'LINE', '8', 'CUT', '10', x, '20', y, '11', x2, '21', y2].join('\n')
	})
	return ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', unit, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...lines, ...inside, '0', 'ENDSEC', '0', 'EOF', ''].join('\n')
}

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

async function open(page: Page, model: { id: number, name: string, body: string | Buffer }) {
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: {} }) }))
	return openViewer(page, server.url, model)
}
const panel = (page: Page) => page.locator('.slide-out-panel')

test('a drawing shows its size and layers, and no tool that needs a surface', async ({ page }) => {
	const { errors } = await open(page, PLATE)

	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	const stats = page.locator('.model-stats-overlay')
	await expect(stats).toContainText('Layers')
	await expect(stats).toContainText('Line segments')
	await expect(stats).not.toContainText('Depth')
	await expect(stats).not.toContainText('Volume')

	const check = panel(page).getByRole('button', { name: /^Print check/ })
	await expect(check).toHaveAttribute('aria-disabled', 'true')
	await expect(check).toHaveAccessibleDescription(/A drawing is flat, so there's nothing to check for printing\./)
	await expect(panel(page).getByRole('button', { name: /^Measurement/ })).not.toHaveAttribute('aria-disabled', 'true')
	expect(errors).toEqual([])
})

test('Chinese, Japanese and Korean text fetches only the slices of the font it needs', async ({ page }) => {
	const slices: { url: string, status: number }[] = []
	page.on('response', (response) => {
		if (response.url().includes('/fonts-cjk/')) {
			slices.push({ url: response.url(), status: response.status() })
		}
	})

	const { errors } = await open(page, { id: 8805, name: 'japanese.dxf', body: fixture('japanese.dxf') })

	// 日本語 is in a few of the 180 slices
	expect(slices.length).toBeGreaterThan(0)
	expect(slices.length).toBeLessThanOrEqual(3)
	expect(slices.map(({ status }) => status)).toEqual(slices.map(() => 200))
	expect(errors).toEqual([])
})

test('a file that names no unit can be given one', async ({ page }) => {
	const { unitPuts } = await open(page, { id: 8802, name: 'bare.dxf', body: rectangle(0) })
	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	const stats = page.locator('.model-stats-overlay')
	await expect(stats).toContainText('100.00 mm')

	await stats.locator('#stats-file-unit').selectOption('in')

	await expect(stats).toContainText('100.00 in')
	expect(unitPuts).toEqual([{ unit: 'in' }])
})

test('a file that names its unit is in that unit, with none to choose', async ({ page }) => {
	await open(page, { id: 8803, name: 'named.dxf', body: rectangle(1) })
	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	const stats = page.locator('.model-stats-overlay')
	await expect(stats).toContainText('100.00 in')
	await expect(stats.locator('#stats-file-unit')).toHaveCount(0)
})

test('it is seen from the front, and measuring snaps to its corners', async ({ page }) => {
	await open(page, { id: 8804, name: 'rectangle.dxf', body: rectangle(4) })
	await page.keyboard.press('t')
	// The viewer's own canvas: the orientation cube has another
	const box = await page.evaluate(() => {
		const { x, y, width, height } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.renderer.domElement.getBoundingClientRect()
		return { x, y, width, height }
	})
	// The view is 22% higher than the drawing (cameraFit.js), which leaves the toolbar room
	const px = box.height / (100 * 1.22)
	const corner = (x: number, y: number, off: number) => [box.x + box.width / 2 + x * px + off, box.y + box.height / 2 - y * px + off] as const

	await page.keyboard.press('m')
	// Two corners of the bottom edge, each clicked 4 px off
	await page.mouse.click(...corner(-20, -50, 4))
	await page.mouse.click(...corner(20, -50, -4))

	await expect(page.locator('body')).toContainText('40.000 mm')
})

test('measuring snaps to the centres of holes and arcs', async ({ page }) => {
	const circle = (x: number, y: number, r: number) => ['0', 'CIRCLE', '8', 'HOLES', '10', x, '20', y, '40', r].join('\n')
	// A quarter arc about (30, 80), from 0° to 90°
	const arc = ['0', 'ARC', '8', 'HOLES', '10', 30, '20', 80, '40', 6, '50', 0, '51', 90].join('\n')
	await open(page, { id: 8806, name: 'holes.dxf', body: rectangle(4, [circle(10, 30, 6), circle(30, 30, 3), arc]) })
	await page.keyboard.press('t')
	const box = await page.evaluate(() => {
		const { x, y, width, height } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.renderer.domElement.getBoundingClientRect()
		return { x, y, width, height }
	})
	const px = box.height / (100 * 1.22)
	// From the drawing's middle, (20, 50)
	const at = (x: number, y: number, off: number) => [box.x + box.width / 2 + (x - 20) * px + off, box.y + box.height / 2 - (y - 50) * px + off] as const

	await page.keyboard.press('m')
	// Near each hole's middle, where no line is
	await page.mouse.click(...at(10, 30, 4))
	await page.mouse.click(...at(30, 30, -4))
	await expect(page.locator('body')).toContainText('20.000 mm')

	// From that hole to the arc's centre
	await page.mouse.click(...at(30, 30, 3))
	await page.mouse.click(...at(30, 80, 3))
	await expect(page.locator('body')).toContainText('50.000 mm')
})

test('a DXF that holds a model opens as one', async ({ page }) => {
	const { errors } = await open(page, { id: 8805, name: 'solids.dxf', body: fixture('solids.dxf') })

	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	await expect(page.locator('.model-stats-overlay')).toContainText('Depth')
	await expect(panel(page).getByRole('button', { name: /^Print check/ })).not.toHaveAttribute('aria-disabled', 'true')
	expect(errors).toEqual([])
})

test('a damaged file says so', async ({ page }) => {
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: {} }) }))
	await openViewer(page, server.url, { id: 8806, name: 'broken.dxf', body: '<<<<<<< HEAD\n0\nSECTION\n' }, { user: 'alice', loads: false })

	await expect(page.locator('body')).toContainText('This DXF file couldn\'t be read. It may be damaged or incomplete.', { timeout: 30000 })
})
