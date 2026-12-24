/**
 * What lies over what on a phone, upright and held sideways, and in short desktop windows:
 * the tools panel, the cards the tools open, and the top bar, in Nextcloud's page.
 */
import { test, expect, type Locator, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube, type Viewer } from './helpers/viewerServer'
import { covered, nextcloudPage, type NextcloudPage } from './helpers/nextcloudPage'

const MODEL = { id: 6161, name: 'cube.stl', body: stlCube(20) }
const DRAWING = { id: 8801, name: 'plate.dxf', body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/drawings/plate.dxf')) }
const VERSIONS = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/versions/owner-two-versions.xml'), 'utf8')

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test.use({ hasTouch: true })

/**
 * Open the cube in a window of that size, with the tools panel closed.
 * @param page - the page
 * @param width - the window's width
 * @param height - the window's height
 * @param look - right to left, or dark
 * @param viewer - who is looking
 */
async function open(page: Page, width: number, height: number, look: NextcloudPage = {}, viewer: Viewer = {}) {
	await page.setViewportSize({ width, height })
	await nextcloudPage(page, look)
	const opened = await openViewer(page, server.url, MODEL, { user: 'alice', openPanel: false, ...viewer })
	await dismissToasts(page)
	return opened
}

/**
 * Take the messages away: they lie over everything for a few seconds.
 * @param page - the page
 */
async function dismissToasts(page: Page) {
	const close = page.locator('.toast .close')
	// Until they stay away: "Model loaded" can come after the model has
	await expect(async () => {
		while (await close.count()) await close.first().click({ timeout: 2000 }).catch(() => {})
		await page.waitForTimeout(400)
		expect(await close.count()).toBe(0)
	}).toPass()
}

const sheet = (page: Page) => page.locator('.slide-out-panel')
const openTools = async (page: Page) => {
	await page.locator('.tools-btn').click()
	await expect(sheet(page)).toBeVisible()
	// Once it has slid in
	await expect(sheet(page)).not.toHaveClass(/slide-panel/)
}
const startTool = async (page: Page, name: string) => {
	await openTools(page)
	await sheet(page).getByRole('button', { name }).first().click()
}

/**
 * The tools panel closes by itself on a phone; beside the model, it is closed here.
 * @param page - the page
 */
async function withoutTools(page: Page) {
	if (page.viewportSize()!.width > 768) await page.locator('.slide-out-panel .close-btn').click()
	await expect(sheet(page)).toBeHidden()
}

/**
 * Compare with the earlier version, from the tools panel.
 * @param page - the page
 */
async function compare(page: Page) {
	await page.route('**/remote.php/dav/versions/**', (route) => route.request().method() === 'PROPFIND'
		? route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: VERSIONS })
		: route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(25) }))
	await startTool(page, 'Compare with earlier version')
	await page.locator('.version-row').first().click()
	await expect(page.getByRole('button', { name: 'Overlay' })).toBeVisible()
	await dismissToasts(page)
}

/**
 * Where the drawing is on the canvas, in CSS pixels, and how far the camera is from it.
 * @param page - the page
 */
function drawn(page: Page) {
	return page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const camera = viewer.camera.camera.value
		camera.updateMatrixWorld(true)
		const { width, height } = document.querySelector('.three-viewer > canvas')!.getBoundingClientRect()
		const xs: number[] = []
		const ys: number[] = []
		viewer.modelRoot.updateMatrixWorld(true)
		viewer.modelRoot.traverse((object: any) => {
			const points = object.geometry?.attributes?.position
			for (let i = 0; i < (points?.count ?? 0); i++) {
				const point = camera.position.clone().fromBufferAttribute(points, i).applyMatrix4(object.matrixWorld).project(camera)
				xs.push((point.x + 1) / 2 * width)
				ys.push((1 - point.y) / 2 * height)
			}
		})
		return {
			left: Math.min(...xs),
			right: Math.max(...xs),
			top: Math.min(...ys),
			width,
			// 0 until the camera has the shape of the canvas, a frame after the page's layout
			height: Math.abs(camera.aspect - width / height) < 0.01 ? height : 0,
			distance: camera.position.length(),
		}
	})
}

/** Whether a drawing wider than the canvas is tall has all of its width on it, and fills that. */
const fills = ({ left, right, width }: { left: number, right: number, width: number }) => left >= 0 && right <= width && right - left > width * 0.8

test.describe('the tools panel on a phone', () => {
	for (const [name, card] of [['Measurement', '.measurement-overlay'], ['Annotation', '.annotation-overlay']]) {
		test(`${name}, started from Print check, is not behind its card`, async ({ page }) => {
			await open(page, 360, 640)
			await startTool(page, 'Print check')
			await expect(page.locator('.print-check-card')).toBeVisible()
			await startTool(page, name)
			await expect(page.locator(card)).toBeVisible()
			expect(await covered(page, `${card} button[aria-label^="Close"]`)).toEqual([])
			await expect(page.locator('.print-check-card')).toHaveCount(0)
		})
	}

	test('a tool started from the keyboard leaves focus in the top bar, not on the page', async ({ page }) => {
		await open(page, 390, 844)
		for (const name of ['Measurement', 'Print check']) {
			await openTools(page)
			await sheet(page).getByRole('button', { name }).first().focus()
			await page.keyboard.press('Enter')
			await expect(sheet(page)).toBeHidden()
			await expect(page.locator('.tools-btn')).toBeFocused()
		}
		// Print check gives focus back to where it was opened from
		await page.locator('.print-check-close').focus()
		await page.keyboard.press('Enter')
		await expect(page.locator('.print-check-card')).toHaveCount(0)
		await expect(page.locator('.tools-btn')).toBeFocused()
	})

	test('a screenshot is of the whole viewer, not of the part above the panel', async ({ page }) => {
		await open(page, 390, 844)
		await openTools(page)
		const canvas = () => page.evaluate(() => {
			const { width, height } = document.querySelector('.three-viewer > canvas') as HTMLCanvasElement
			return { width, height }
		})
		await expect.poll(async () => { const { width, height } = await canvas(); return height / width }).toBeLessThan(1.2)
		const above = await canvas()

		const row = sheet(page).getByRole('button', { name: 'Screenshot' }).first()
		if (!await row.isVisible()) await sheet(page).locator('[aria-controls="panel-section-export"]').click()
		const [download] = await Promise.all([page.waitForEvent('download'), row.click()])
		const png = fs.readFileSync(await download.path())
		const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
		// The window under Nextcloud's header, in the canvas's own pixels
		expect(width).toBe(above.width)
		expect(height / width).toBeCloseTo(794 / 390, 1)

		// The model is in the middle of it, unlike at the top of it
		const middle = await page.evaluate(async (data) => {
			const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
			const copy = new OffscreenCanvas(image.width, image.height).getContext('2d')!
			copy.drawImage(image, 0, 0)
			const pixel = (x: number, y: number) => [...copy.getImageData(x, y, 1, 1).data].join()
			return pixel(image.width >> 1, image.height >> 1) !== pixel(image.width >> 1, 2)
		}, png.toString('base64'))
		expect(middle).toBe(true)
		// And the panel has its room back
		expect(await canvas()).toEqual(above)
	})

	test('the turntable is recorded from the whole viewer', async ({ page }) => {
		await open(page, 390, 844)
		await openTools(page)
		const row = sheet(page).getByRole('button', { name: 'Record turntable' })
		if (!await row.isVisible()) await sheet(page).locator('[aria-controls="panel-section-export"]').click()
		await row.click()
		await expect(page.getByRole('dialog', { name: 'Record turntable' })).toBeVisible()
		await expect(sheet(page)).toBeHidden()
		await expect.poll(() => page.evaluate(() => Math.round(document.querySelector('.three-viewer > canvas')!.getBoundingClientRect().height))).toBe(794)
	})

	test('a drawing fitted above the panel still fits once the panel is closed, unless it was moved', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 })
		await nextcloudPage(page)
		await openViewer(page, server.url, DRAWING, { user: 'alice', openPanel: false })
		await dismissToasts(page)
		await openTools(page)
		await expect.poll(async () => { const { height } = await drawn(page); return height > 0 && height < 500 }).toBe(true)
		await sheet(page).getByRole('button', { name: 'Fit to View' }).first().click()
		await expect.poll(async () => fills(await drawn(page))).toBe(true)
		// Below the top bar, which is over the canvas
		expect((await drawn(page)).top).toBeGreaterThan(56)
		await page.locator('.slide-out-panel .close-btn').click()
		await expect.poll(async () => (await drawn(page)).height).toBe(794)
		await expect.poll(async () => fills(await drawn(page))).toBe(true)

		// Zoomed by hand, it is left as it is; Reset view then shows all of it
		await openTools(page)
		await expect.poll(async () => { const { height } = await drawn(page); return height > 0 && height < 500 }).toBe(true)
		await page.mouse.move(195, 250)
		await page.mouse.wheel(0, -600)
		await expect.poll(async () => fills(await drawn(page))).toBe(false)
		await page.waitForTimeout(500)
		const zoomed = await drawn(page)
		await page.locator('.slide-out-panel .close-btn').click()
		await expect.poll(async () => (await drawn(page)).height).toBe(794)
		expect((await drawn(page)).distance).toBeCloseTo(zoomed.distance, 3)
		await page.locator('.minimal-top-bar [aria-label="Reset view"]').click()
		await expect.poll(async () => fills(await drawn(page))).toBe(true)
	})

	test('held sideways, the panel keeps its height for its rows', async ({ page }) => {
		await open(page, 667, 375)
		await openTools(page)
		expect((await sheet(page).locator('.panel-header').boundingBox())!.height).toBeLessThanOrEqual(48)
	})

	for (const [name, card] of [
		['Measurement', '.measurement-overlay'],
		['Annotation', '.annotation-overlay'],
		['Print check', '.print-check-card'],
		['Model Statistics', '.model-stats-overlay'],
	]) {
		test(`${name} takes the tools panel away, so its own card can be used`, async ({ page }) => {
			await open(page, 390, 844)
			await startTool(page, name)
			await expect(page.locator(card)).toBeVisible()
			await expect(sheet(page)).toBeHidden()
			expect(await covered(page, `${card} button[aria-label^="Close"]`)).toEqual([])

			// Turned off from its row, the panel stays: nothing is waiting behind it
			await openTools(page)
			await sheet(page).getByRole('button', { name }).first().click()
			await expect(page.locator(card)).toBeHidden()
			await expect(sheet(page)).toBeVisible()
		})
	}

	test('the model stays in view above the panel, and can be turned there', async ({ page }) => {
		await open(page, 390, 844)
		await openTools(page)
		const boxes = await page.evaluate(() => {
			const canvas = document.querySelector('.three-viewer > canvas')!.getBoundingClientRect()
			const panel = document.querySelector('.slide-out-panel')!.getBoundingClientRect()
			const middle = document.elementFromPoint(canvas.x + canvas.width / 2, (canvas.top + panel.top) / 2)
			return { canvasBottom: canvas.bottom, panelTop: panel.top, canvasHeight: canvas.height, middle: middle?.tagName }
		})
		// The panel's round corners lie over the end of it
		expect(boxes.canvasBottom).toBeLessThanOrEqual(boxes.panelTop + 20)
		expect(boxes.canvasHeight).toBeGreaterThan(300)
		expect(boxes.middle).toBe('CANVAS')

		const camera = () => page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.camera.camera.value.position.x)
		const before = await camera()
		await page.mouse.move(195, 250)
		await page.mouse.down()
		await page.mouse.move(275, 250, { steps: 4 })
		await page.mouse.up()
		await expect.poll(camera).not.toBeCloseTo(before, 2)

		await page.locator('.slide-out-panel .close-btn').click()
		await expect.poll(() => page.evaluate(() => {
			const canvas = document.querySelector('.three-viewer > canvas')!.getBoundingClientRect()
			return Math.round(canvas.bottom)
		})).toBe(844)
	})

	test('a model opens in full view, whatever the panel was left as', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('3dviewer-panel-open', 'true'))
		await open(page, 390, 844)
		await expect(sheet(page)).toBeHidden()
		// What a desktop window of the same browser was left as is not a phone's to change
		await openTools(page)
		await page.locator('.slide-out-panel .close-btn').click()
		await expect(sheet(page)).toBeHidden()
		expect(await page.evaluate(() => localStorage.getItem('3dviewer-panel-open'))).toBe('true')
	})
})

test('on a desktop the tools panel opens as it was left', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('3dviewer-panel-open', 'true'))
	await open(page, 1280, 800)
	await expect(sheet(page)).toBeVisible()
})

test.describe('comparing', () => {
	for (const [width, height] of [[360, 640], [390, 844], [844, 390]]) {
		test(`every button can be pressed at ${width}x${height}, and the table read to its end`, async ({ page }) => {
			await open(page, width, height)
			await compare(page)
			await withoutTools(page)

			const tooSmall = () => page.evaluate(() => [...document.querySelectorAll('.comparison-btn')]
				.filter((button) => button.getBoundingClientRect().height < 44).length)
			expect(await covered(page, '.comparison-btn')).toEqual([])
			if (width < 768) expect(await tooSmall()).toBe(0)

			const changes = page.getByRole('button', { name: 'Changes' })
			await changes.click()
			await expect(changes).toHaveAttribute('aria-pressed', 'true', { timeout: 20000 })
			// Its key is in the table's card, which opens for it and leaves the buttons clear
			const size = page.getByLabel(/Smallest change coloured/)
			await size.scrollIntoViewIfNeeded()
			expect(await covered(page, '.diff-changes-size-input')).toEqual([])
			expect(await covered(page, '.comparison-btn')).toEqual([])
		})
	}

	for (const [width, height] of [[820, 1180], [1280, 800], [1920, 1080]]) {
		test(`every button is clear of the open tools panel at ${width}x${height}`, async ({ page }) => {
			await open(page, width, height)
			await compare(page)
			await expect(sheet(page)).toBeVisible()
			expect(await covered(page, '.comparison-btn')).toEqual([])
			expect(await covered(page, '.diff-close-btn')).toEqual([])
		})
	}

	test('every button can be pressed right to left, where the 3D controller stands in the same corner', async ({ page }) => {
		await open(page, 1280, 800, { rtl: true })
		await compare(page)
		await withoutTools(page)
		expect(await covered(page, '.comparison-btn')).toEqual([])
		expect(await covered(page, '.diff-close-btn')).toEqual([])
	})
})

test.describe('Model Statistics', () => {
	for (const [width, height] of [[844, 390], [360, 640], [667, 375], [640, 360], [1366, 650]]) {
		test(`can be read to its end at ${width}x${height}`, async ({ page }) => {
			await open(page, width, height)
			await startTool(page, 'Model Statistics')
			await withoutTools(page)
			await expect(page.locator('.model-stats-overlay')).toBeVisible()
			const ends = await page.evaluate(() => {
				const content = document.querySelector('.stats-panel-content')!
				content.scrollTop = content.scrollHeight
				return {
					card: document.querySelector('.model-stats-overlay')!.getBoundingClientRect().bottom,
					row: [...document.querySelectorAll('.model-stats-overlay .stat-row')].at(-1)!.getBoundingClientRect().bottom,
					viewer: document.querySelector('.three-viewer')!.getBoundingClientRect().bottom,
				}
			})
			expect(ends.row).toBeLessThanOrEqual(ends.card)
			expect(ends.card).toBeLessThanOrEqual(ends.viewer)
		})
	}
})

test.describe('Print check and the performance panel', () => {
	test('a phone held sideways starts without the performance panel, and Print check has the height', async ({ page }) => {
		await open(page, 844, 390)
		await startTool(page, 'Print check')
		await expect(page.locator('.print-check-body')).toBeVisible()
		// Frames have been drawn, which is when the panel would show
		await expect(page.locator('.performance-stats')).toHaveCount(0)
		expect(await covered(page, '.print-check-unit select')).toEqual([])
		const card = (await page.locator('.print-check-card').boundingBox())!
		expect(card.height).toBeGreaterThan(200)
		expect(card.y + card.height).toBeLessThanOrEqual(390)

		// Still there to be asked for
		await page.locator('.fps-badge').click()
		await expect(page.locator('.performance-stats')).toBeVisible()
	})

	for (const [width, height] of [[1366, 600], [1280, 800]]) {
		test(`Print check ends above the performance panel at ${width}x${height}`, async ({ page }) => {
			await open(page, width, height)
			await startTool(page, 'Print check')
			await expect(page.locator('.print-check-body')).toBeVisible()
			await expect(page.locator('.performance-stats')).toBeVisible()
			await expect.poll(async () => {
				const card = (await page.locator('.print-check-card').boundingBox())!
				const hud = (await page.locator('.performance-stats').boundingBox())!
				return card.y + card.height <= hud.y
			}).toBe(true)
		})
	}
})

test.describe('the top bar', () => {
	for (const rtl of [true, false]) {
		for (const width of [390, 600, 1280]) {
			test(`Reset view is clear of Nextcloud's navigation button at ${width}px, ${rtl ? 'right to left' : 'left to right'}`, async ({ page }) => {
				await open(page, width, 844, { rtl })
				await expect(page.locator('.app-navigation-toggle')).toBeVisible()
				expect(await covered(page, '.minimal-top-bar [aria-label="Reset view"]')).toEqual([])
				expect(await covered(page, '.tools-btn')).toEqual([])
			})
		}
	}
})

test.describe('the navigation', () => {
	const navigation = (page: Page) => page.locator('.app-navigation')
	const files = (page: Page) => page.route('**/apps/threedviewer/api/files/list*', (route) => route.fulfill({
		status: 200, contentType: 'application/json', body: JSON.stringify({ folders: [{ name: 'Models', path: '/Models', count: 1, files: [], children: [] }], files: [] }),
	}))

	test('closes on a phone once a list is chosen', async ({ page }) => {
		await files(page)
		await open(page, 390, 844)
		for (const name of ['By Folders', 'By Folders', 'Viewer']) {
			await page.locator('.app-navigation-toggle').click()
			await expect(navigation(page)).not.toHaveClass(/app-navigation--closed/)
			await navigation(page).getByText(name).click()
			await expect(navigation(page)).toHaveClass(/app-navigation--closed/)
		}
	})

	test('stays beside the list on a desktop', async ({ page }) => {
		await files(page)
		await open(page, 1366, 800)
		await navigation(page).getByText('By Folders').click()
		await page.waitForTimeout(500)
		await expect(navigation(page)).not.toHaveClass(/app-navigation--closed/)
	})
})

for (const dark of [false, true]) {
	test(`the kinds of measurement can be read, at rest and pointed at, ${dark ? 'dark' : 'light'} theme`, async ({ page }) => {
		await open(page, 390, 844, { dark })
		await startTool(page, 'Measurement')
		const contrast = (button: Locator) => button.evaluate((element) => {
			const parse = (colour: string) => (colour.match(/[\d.]+/g) || []).map(Number)
			const over = (colour: number[], below: number[]) => {
				const alpha = colour[3] ?? 1
				return [0, 1, 2].map((i) => colour[i] * alpha + below[i] * (1 - alpha))
			}
			const luminance = (colour: number[]) => {
				const [r, g, b] = colour.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
				return 0.2126 * r + 0.7152 * g + 0.0722 * b
			}
			const { color, backgroundColor } = getComputedStyle(element)
			const card = parse(getComputedStyle(element.closest('.measurement-overlay')!).backgroundColor)
			// The card is see-through: the worst of a white and a black scene behind it
			return Math.min(...[[255, 255, 255], [0, 0, 0]].map((scene) => {
				const background = over(parse(backgroundColor), over(card, scene))
				const [a, b] = [luminance(over(parse(color), background)), luminance(background)]
				return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
			}))
		})
		for (const name of ['Distance', 'Angle']) {
			const button = page.locator('.measurement-mode').getByRole('button', { name })
			await page.mouse.move(0, 0)
			expect.soft(await contrast(button), name).toBeGreaterThanOrEqual(4.5)
			await button.hover()
			expect.soft(await contrast(button), `${name}, pointed at`).toBeGreaterThanOrEqual(4.5)
		}
	})
}

test('the chosen kind of measurement has the system\'s highlight in forced colours', async ({ page }) => {
	await page.emulateMedia({ forcedColors: 'active' })
	await open(page, 390, 844)
	await startTool(page, 'Measurement')
	const [chosen, highlight] = await page.locator('.measurement-mode button[aria-pressed="true"]').evaluate((button) => {
		const probe = document.createElement('div')
		probe.style.cssText = 'forced-color-adjust: none; background: Highlight'
		document.body.append(probe)
		return [button, probe].map((element) => getComputedStyle(element).backgroundColor)
	})
	expect(chosen).toBe(highlight)
})
