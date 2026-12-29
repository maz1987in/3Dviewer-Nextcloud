/**
 * DXF drawings through the whole viewer: seen from the front, measured corner to corner in
 * the file's unit, their layers in Parts, and the tools that need a surface off; and DWG
 * drawings, turned into DXF by LibreDWG under the page's CSP. What is read from a file is
 * pinned in `tests/unit/drawings/`.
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

test('a drawing says what of it isn\'t shown, each kind on a row of its own', async ({ page }) => {
	const image = ['0', 'IMAGE', '8', '0'].join('\n')
	const { errors } = await open(page, { id: 8806, name: 'images.dxf', body: rectangle(4, [image, image]) })

	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	const stats = page.locator('.model-stats-overlay')
	await expect(stats).toContainText('This file also holds things that aren\'t shown here:')
	const row = stats.locator('.stat-row', { hasText: 'Images:' })
	await expect(row).toContainText('2')
	// The count at the far end of it, as in the panel's other rows
	await expect(row).toHaveCSS('justify-content', 'space-between')
	await expect(row).toHaveCSS('display', 'flex')
	expect(errors).toEqual([])
})

/** A DXF's block for a sheet with these entities on it. */
const sheet = (name: string, inside: string[]) => ['0', 'BLOCK', '8', '0', '2', name, '70', '0', '10', '0', '20', '0', '30', '0', '3', name, ...inside, '0', 'ENDBLK', '8', '0'].join('\n')
const revision = ['0', 'TEXT', '8', '0', '10', '0', '20', '0', '40', '5', '1', 'REV C'].join('\n')
const viewport = ['0', 'VIEWPORT', '8', '0', '67', '1', '10', '5', '20', '4', '40', '12', '41', '9', '68', '1', '69', '1'].join('\n')
/** A drawing (a rectangle in its model) with these sheets. */
const withSheets = (sheets: string[], drawing = rectangle(4, [viewport])) => drawing.replace('0\nSECTION\n2\nENTITIES', ['0', 'SECTION', '2', 'BLOCKS', ...sheets, '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'].join('\n'))
const TWO_SHEETS = withSheets([sheet('*Paper_Space0', [revision]), sheet('*Paper_Space1', [revision, viewport])])
const TWO_ARENT_SHOWN = 'This drawing also has 2 sheets laid out for printing, which aren\'t shown here.'
const VISITOR = { user: null, publicToken: 'sheets', lite: true }

test('a drawing says how many sheets it has that aren\'t shown, and nothing of empty ones', async ({ page }) => {
	const { errors } = await open(page, { id: 8811, name: 'plan.dxf', body: TWO_SHEETS })
	const section = page.locator('#panel-section-drawing')
	await expect(section).toContainText(TWO_ARENT_SHOWN)
	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	await expect(page.locator('.model-stats-overlay .stat-row', { hasText: 'Sheets:' })).toContainText('2')
	expect(errors).toEqual([])

	await open(page, { id: 8812, name: 'empty-sheets.dxf', body: withSheets([sheet('*Paper_Space0', [viewport])]) })
	await expect(section).toContainText('Not available for drawings')
	await expect(section).not.toContainText('sheet')
	await expect(page.locator('.toast .msg')).toHaveText('Loaded empty-sheets.dxf')
})

test('says so as it opens too, with the tools panel closed', async ({ page }) => {
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: {} }) }))
	const { errors } = await openViewer(page, server.url, { id: 8813, name: 'plan.dxf', body: TWO_SHEETS }, { user: 'alice', openPanel: false })

	const said = page.locator('.toast .msg')
	await expect(said).toHaveCount(1)
	await expect(said).toContainText('Loaded plan.dxf')
	await expect(said).toContainText(TWO_ARENT_SHOWN)
	expect(errors).toEqual([])
})

test('the light viewer says so on the drawing, until it is dismissed', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, { id: 8814, name: 'plan.dxf', body: TWO_SHEETS }, VISITOR)
	const note = page.locator('.viewer-sheets-note')
	await expect(note).toContainText(TWO_ARENT_SHOWN)

	// On a phone it is clear of the buttons in the other corner
	await page.setViewportSize({ width: 390, height: 780 })
	const [low, buttons] = [(await note.boundingBox())!, (await page.locator('.viewer-bottom-actions').boundingBox())!]
	expect(low.y + low.height).toBeLessThanOrEqual(buttons.y)

	await note.getByRole('button', { name: 'Dismiss' }).click()
	await expect(note).toHaveCount(0)
	expect(errors).toEqual([])
})

test('the light viewer says nothing of empty sheets', async ({ page }) => {
	await openViewer(page, server.url, { id: 8815, name: 'empty-sheets.dxf', body: withSheets([sheet('*Paper_Space0', [viewport])]) }, VISITOR)
	await expect(page.locator('[aria-controls="viewer-stats-panel"]')).toBeVisible()
	await expect(page.locator('.viewer-sheets-note')).toHaveCount(0)
})

test('a drawing with nothing but sheets that can\'t be shown says that in the error box', async ({ page }) => {
	const nothing = ['0', 'SECTION', '2', 'ENTITIES', '0', 'ENDSEC', '0', 'EOF', ''].join('\n')
	await openViewer(page, server.url, { id: 8816, name: 'sheets.dxf', body: withSheets([sheet('*Paper_Space0', [revision])], nothing) }, { ...VISITOR, loads: false })

	await expect(page.locator('.threedviewer-wrapper')).toContainText('This drawing has no model to show, only sheets laid out for printing, which can\'t be shown here.')
})

test('a label and a survey point beside a cube are seen with it, and are none of its size or faces', async ({ page }) => {
	const at = (corners: number[][]) => ['0', '3DFACE', '8', 'CUBE', ...corners.flatMap(([x, y, z], i) => [10 + i, x, 20 + i, y, 30 + i, z])].join('\n')
	const cube = [
		[[0, 0, 0], [0, 20, 0], [20, 20, 0], [20, 0, 0]], [[0, 0, 20], [20, 0, 20], [20, 20, 20], [0, 20, 20]],
		[[0, 0, 0], [20, 0, 0], [20, 0, 20], [0, 0, 20]], [[20, 0, 0], [20, 20, 0], [20, 20, 20], [20, 0, 20]],
		[[20, 20, 0], [0, 20, 0], [0, 20, 20], [20, 20, 20]], [[0, 20, 0], [0, 0, 0], [0, 0, 20], [0, 20, 20]],
	].map(at)
	const label = ['0', 'TEXT', '8', 'NOTES', '62', '1', '10', '26', '20', '0', '30', '0', '40', '5', '1', 'PART No. 12'].join('\n')
	const point = ['0', 'POINT', '8', 'SURVEY', '10', '0', '20', '40', '30', '0'].join('\n')
	const body = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES', ...cube, label, point, '0', 'ENDSEC', '0', 'EOF', ''].join('\n')
	const { errors } = await open(page, { id: 8809, name: 'part.dxf', body })

	await panel(page).getByRole('button', { name: /^Print check/ }).click()
	const card = page.locator('.print-check-card')
	await expect(card).toContainText('Fits the build volume')
	await card.locator('#print-check-printer').selectOption('custom')
	await card.locator('#print-check-width').fill('10')
	await card.locator('#print-check-width').dispatchEvent('change')
	await expect(card).toContainText('10 mm too wide')

	// The light viewer counts for itself
	await openViewer(page, server.url, { id: 8810, name: 'part.dxf', body }, { user: null, publicToken: 'part', lite: true })
	await page.locator('[aria-controls="viewer-stats-panel"]').click()
	const stats = page.locator('.viewer-stats-panel')
	await expect(stats).toContainText('20.00 × 20.00 × 20.00 mm')
	await expect(stats.locator('.stats-row', { hasText: 'Faces' })).toContainText('12')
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

/** Two red lines 200 long, 40 apart: the lower one DASHED (10 on, 10 off), the upper one continuous. */
function dashedAndSolid() {
	const groups = [
		'0', 'SECTION', '2', 'TABLES',
		'0', 'TABLE', '2', 'LTYPE', '70', '2',
		'0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid', '72', '65', '73', '0', '40', '0',
		'0', 'LTYPE', '2', 'DASHED', '70', '0', '3', 'Dashed', '72', '65', '73', '2', '40', '20', '49', '10', '74', '0', '49', '-10', '74', '0',
		'0', 'ENDTAB', '0', 'ENDSEC',
		'0', 'SECTION', '2', 'ENTITIES',
		'0', 'LINE', '8', '0', '6', 'DASHED', '62', '1', '10', '0', '20', '0', '30', '0', '11', '200', '21', '0', '31', '0',
		'0', 'LINE', '8', '0', '62', '1', '10', '0', '20', '40', '30', '0', '11', '200', '21', '40', '31', '0',
		'0', 'ENDSEC', '0', 'EOF', '',
	]
	return groups.join('\n')
}

/** For each row of the canvas with red in it, how many separate runs of red it has. */
const redRuns = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const canvas = viewer.renderer.domElement as HTMLCanvasElement
	const copy = document.createElement('canvas')
	copy.width = canvas.width
	copy.height = canvas.height
	const ctx = copy.getContext('2d')!
	ctx.drawImage(canvas, 0, 0)
	const { data } = ctx.getImageData(0, 0, copy.width, copy.height)
	const rows: number[] = []
	for (let y = 0; y < copy.height; y++) {
		let runs = 0
		let inRun = false
		let gap = 0
		for (let x = 0; x < copy.width; x++) {
			const i = (y * copy.width + x) * 4
			const red = data[i] > 120 && data[i + 1] < data[i] * 0.5 && data[i + 2] < data[i] * 0.5
			if (red) {
				if (!inRun) runs++
				inRun = true
				gap = 0
			} else if (inRun && ++gap > 2) {
				inRun = false
			}
		}
		if (runs > 0) rows.push(runs)
	}
	return rows
})

test('a line is drawn in its line type\'s dashes, and a continuous one solid', async ({ page }) => {
	const { errors } = await open(page, { id: 8806, name: 'dashed.dxf', body: dashedAndSolid() })

	await expect.poll(async () => (await redRuns(page)).length).toBeGreaterThan(0)
	const rows = await redRuns(page)
	// The dashed line is ten dashes; the solid one, one run
	expect(Math.max(...rows)).toBeGreaterThanOrEqual(9)
	expect(Math.max(...rows)).toBeLessThanOrEqual(11)
	expect(rows.filter((runs) => runs === 1).length).toBeGreaterThan(0)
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
	// "Model loaded" comes up beside the measurements, over the arc
	await page.locator('.toast .close').click()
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

/** A red line cleared in its middle by a mask, and green text on a blue fill whose layer sorts after the text's. */
function layered() {
	const groups = [
		[0, 'SECTION', 2, 'ENTITIES'],
		[0, 'LINE', 8, 'A-LINE', 62, 1, 10, 0, 20, 80, 11, 90, 21, 80],
		[0, 'WIPEOUT', 8, 'A-LINE', 100, 'AcDbEntity', 100, 'AcDbWipeout', 90, 0, 10, 30, 20, 70, 30, 0, 11, 30, 21, 0, 31, 0, 12, 0, 22, 20, 32, 0,
			13, 1, 23, 1, 70, 7, 280, 1, 71, 1, 91, 2, 14, -0.5, 24, -0.5, 14, 0.5, 24, 0.5],
		[0, 'HATCH', 8, 'Z-FILL', 62, 5, 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1, 2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 3, 72, 0, 73, 1, 93, 4,
			10, 0, 20, 0, 10, 90, 20, 0, 10, 90, 20, 50, 10, 0, 20, 50, 97, 0, 75, 0, 76, 1, 98, 0],
		[0, 'TEXT', 8, 'A-TEXT', 62, 3, 10, 10, 20, 10, 40, 30, 1, 'HH'],
		// Half see-through, over the start of the line
		[0, 'HATCH', 8, 'Z-ZONE', 62, 2, 440, 0x02000080, 10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1, 2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 3, 72, 0, 73, 1, 93, 4,
			10, 0, 20, 70, 10, 15, 20, 70, 10, 15, 20, 90, 10, 0, 20, 90, 97, 0, 75, 0, 76, 1, 98, 0],
		[0, 'ENDSEC', 0, 'EOF'],
	]
	return groups.flat().join('\n') + '\n'
}

test('text on a fill is seen whatever their layers are called, and a mask hides the line under it', async ({ page }) => {
	const { errors } = await open(page, { id: 8809, name: 'layered.dxf', body: layered() })

	// Both ends of the line, and nothing between them
	await expect.poll(async () => Math.max(0, ...await redRuns(page))).toBe(2)
	const green = await page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const canvas = viewer.renderer.domElement as HTMLCanvasElement
		const copy = document.createElement('canvas')
		copy.width = canvas.width
		copy.height = canvas.height
		const ctx = copy.getContext('2d')!
		ctx.drawImage(canvas, 0, 0)
		const { data } = ctx.getImageData(0, 0, copy.width, copy.height)
		let count = 0
		for (let i = 0; i < data.length; i += 4) {
			count += Number(data[i + 1] > 100 && data[i] < data[i + 1] * 0.5 && data[i + 2] < data[i + 1] * 0.5)
		}
		return count
	})
	expect(green).toBeGreaterThan(500)
	expect(errors).toEqual([])
})

test('a DWG opens as the drawing it is, with LibreDWG fetched under the CSP, and its layers in Parts', async ({ page }) => {
	const wasm: number[] = []
	page.on('response', (response) => {
		if (response.url().endsWith('/libredwg/libredwg-web.wasm')) {
			wasm.push(response.status())
		}
	})
	const violations: string[] = []
	page.on('console', (message) => {
		if (/Content Security Policy|EvalError/.test(message.text())) {
			violations.push(message.text())
		}
	})

	const { errors } = await open(page, { id: 8807, name: 'sample_2018.dwg', body: fixture('sample_2018.dwg') })

	expect(wasm).toEqual([200])
	await panel(page).getByRole('button', { name: 'Parts', exact: true }).click()
	const parts = panel(page).getByRole('tree', { name: 'Parts' })
	await expect(parts).toContainText('Tavolo 1')
	await panel(page).getByRole('button', { name: /^Model Statistics/ }).click()
	await expect(page.locator('.model-stats-overlay')).toContainText('Layers')
	expect(errors).toEqual([])
	expect(violations).toEqual([])
})

test('a file that is no DWG says it can\'t be read as one', async ({ page }) => {
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: {} }) }))
	await openViewer(page, server.url, { id: 8808, name: 'broken.dwg', body: 'AC1032 but nothing more' }, { user: 'alice', loads: false })

	await expect(page.locator('body')).toContainText('This DWG file couldn\'t be read. It may be damaged or incomplete.', { timeout: 30000 })
})
