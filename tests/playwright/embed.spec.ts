/**
 * The embed page another site frames: the model with only the embed's own controls, or
 * a plain message once the share may no longer be embedded. The server's side, which
 * shares may be shown and who may frame them, is pinned by the PHP HTTP tests.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { startServer, openViewer, stlCube, type Viewer } from './helpers/viewerServer'

const MODEL = { id: 7501, name: 'cube.stl', body: stlCube(10) }
const SHARE_URL = 'https://cloud.example/s/embtok'
const DOWNLOAD_URL = 'https://cloud.example/s/embtok/download'
const EMBED: Viewer = { user: null, publicToken: 'embtok', embed: { shareUrl: SHARE_URL, downloadUrl: DOWNLOAD_URL } }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const open = (page: Page, viewer: Viewer = EMBED) => openViewer(page, server.url, MODEL, viewer)

/** A `view` value as the app writes it: version 1, base64url JSON with one-letter keys. */
const link = (view: object) => `1.${Buffer.from(JSON.stringify(view)).toString('base64url')}`

test('the embed shows the model with only its own controls', async ({ page }) => {
	const { errors } = await open(page)

	await expect(page.locator('canvas')).toBeVisible()
	await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible()
	await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute('href', DOWNLOAD_URL)
	const openIn = page.getByRole('link', { name: 'Open in Nextcloud' })
	await expect(openIn).toHaveAttribute('href', SHARE_URL)
	await expect(openIn).toHaveAttribute('target', '_blank')
	await expect(openIn).toHaveAttribute('rel', 'noopener noreferrer')
	for (const name of ['Screenshot', 'Model info', 'Copy link to this view']) {
		await expect(page.getByRole('button', { name })).toHaveCount(0)
	}
	expect(errors).toEqual([])
})

test('no download when the share hides it', async ({ page }) => {
	const { errors } = await open(page, { ...EMBED, embed: { shareUrl: SHARE_URL, downloadUrl: null } })

	await expect(page.getByRole('button', { name: 'Full screen' })).toBeVisible()
	await expect(page.getByRole('link', { name: 'Download' })).toHaveCount(0)
	expect(errors).toEqual([])
})

test('a gone share says so', async ({ page }) => {
	const { errors } = await open(page, { ...EMBED, embed: 'gone' })

	await expect(page.locator('[role="status"]')).toHaveText('This model is no longer shared')
	await expect(page.locator('canvas')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('a failed load does not say the share is gone', async ({ page }) => {
	const { errors } = await open(page, { ...EMBED, embed: 503 })

	await expect(page.locator('[role="status"]')).toHaveText('Couldn\'t load the model. Try again later.')
	await expect(page.locator('canvas')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('a view in the embed code sets the camera', async ({ page }) => {
	const { errors } = await open(page, { ...EMBED, query: `view=${link({ c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 } })}` })

	const inModel = await page.evaluate(() => {
		// As view-links.spec.ts reads the light viewer: through the root vnode on its container
		const viewer = (document.querySelector('#threedviewer-public') as any)._vnode.component.subTree.component.proxy
		const model = viewer.linkModel
		model.updateWorldMatrix(true, false)
		return { position: model.worldToLocal(viewer.camera.position.clone()).toArray(), target: model.worldToLocal(viewer.controls.target.clone()).toArray() }
	})
	inModel.position.forEach((v: number, i: number) => expect(v).toBeCloseTo([30, 40, 50][i], 3))
	inModel.target.forEach((v: number, i: number) => expect(v).toBeCloseTo([5, 5, 5][i], 3))
	expect(errors).toEqual([])
})

test('full screen from the keyboard', async ({ page }) => {
	await open(page)
	const button = page.getByRole('button', { name: 'Full screen' })
	await expect(button).toHaveAttribute('aria-pressed', 'false')

	await button.focus()
	await page.keyboard.press('Enter')

	await expect(button).toHaveAttribute('aria-pressed', 'true')
	await page.keyboard.press('Enter')
	await expect(button).toHaveAttribute('aria-pressed', 'false')
})

// Spark draws a splat with workers it starts from blob: URLs, which the embed page's
// policy allows (lib/Listener/CspListener.php); none of it may be refused
test('a splat embeds', async ({ page }) => {
	const policy: string[] = []
	page.on('console', (message) => { if (message.text().includes('Content Security Policy')) policy.push(message.text()) })
	const splat = { id: 7511, name: 'grid.spz', body: fs.readFileSync('tests/fixtures/splats/grid.spz') }
	const { errors } = await openViewer(page, server.url, splat, EMBED)

	await expect.poll(() => page.evaluate(() => {
		const viewer = (document.querySelector('#threedviewer-public') as any)?._vnode?.component?.subTree?.component?.proxy
		let count = null
		viewer?.scene?.traverse((child: any) => { if (child.userData?.tdvSplat) count = child.userData.tdvSplat.count })
		return { count, spark: Boolean(viewer?.scene?.getObjectByName('tdv-spark')) }
	}), { timeout: 20000 }).toEqual({ count: 1000, spark: true })
	expect(policy).toEqual([])
	expect(errors).toEqual([])
})

test.describe('in a page that scrolls', () => {
	/** A long page of another site with the model in a frame, as the embed code makes it */
	async function openHost(page: Page, model: { id: number, name: string, body: string | Buffer } = MODEL) {
		// The app's requests from the frame are answered as for the embed page alone
		await openViewer(page, server.url, model, EMBED)
		const address = page.url()
		await page.route('**/host.html', (route) => route.fulfill({
			contentType: 'text/html',
			body: `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;height:4000px"><div style="height:120px">Above</div><iframe src="${address}" style="display:block;border:0;width:100%;height:480px" allowfullscreen></iframe>`,
		}))
		await page.goto(`${server.url}/host.html`)
		const frame = page.frameLocator('iframe')
		await expect(frame.locator('.viewer-bottom-actions')).toBeVisible({ timeout: 20000 })
		return frame
	}
	const scrolled = (page: Page) => page.evaluate(() => window.scrollY)
	/** The camera's distance and direction, in the frame */
	const camera = (page: Page) => page.frames()[1].evaluate(() => {
		const viewer = (document.querySelector('#threedviewer-public') as any)._vnode.component.subTree.component.proxy
		return { distance: viewer.camera.position.distanceTo(viewer.controls.target), azimuth: viewer.controls.getAzimuthalAngle(), y: viewer.controls.target.y }
	})

	test('the wheel scrolls the page past the model, and zooms with Ctrl or in full screen', async ({ page }) => {
		const frame = await openHost(page)
		const before = await camera(page)
		await page.mouse.move(640, 360)

		await page.mouse.wheel(0, 100)
		await expect.poll(() => scrolled(page)).toBeGreaterThan(50)
		expect((await camera(page)).distance).toBeCloseTo(before.distance, 4)
		await expect(frame.locator('.viewer-hint')).toHaveText(/^Hold (Ctrl|⌘) and scroll to zoom$/)

		const there = await scrolled(page)
		await page.keyboard.down('Control')
		await page.mouse.wheel(0, 100)
		await page.keyboard.up('Control')
		await expect.poll(async () => (await camera(page)).distance).toBeGreaterThan(before.distance * 1.01)
		expect(await scrolled(page)).toBe(there)

		// Said once, not each time the reader scrolls past
		await expect(frame.locator('.viewer-hint')).toHaveCount(0, { timeout: 8000 })
		await page.mouse.wheel(0, 20)
		await page.waitForTimeout(300)
		await expect(frame.locator('.viewer-hint')).toHaveCount(0)

		await frame.getByRole('button', { name: 'Full screen' }).click()
		await expect(frame.getByRole('button', { name: 'Full screen' })).toHaveAttribute('aria-pressed', 'true')
		await expect(frame.locator('canvas')).toHaveCSS('touch-action', 'none')
		const large = await camera(page)
		await page.mouse.move(640, 360)
		await page.mouse.wheel(0, 100)
		await expect.poll(async () => (await camera(page)).distance).toBeGreaterThan(large.distance * 1.01)
	})

	test('Ctrl and the wheel zoom a step at a time while the page around has the focus, and a pinch as before', async ({ page }) => {
		await openHost(page)
		// The frame then never hears the Ctrl key go down
		expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
		await page.mouse.move(640, 360)
		const settled = async () => {
			await page.waitForTimeout(500)
			return (await camera(page)).distance
		}

		const before = await settled()
		await page.keyboard.down('Control')
		await page.mouse.wheel(0, 100)
		const out = await settled()
		expect(out / before).toBeGreaterThan(1.03)
		expect(out / before).toBeLessThan(1.15)
		await page.mouse.wheel(0, -100)
		expect(await settled()).toBeCloseTo(before, 3)
		await page.keyboard.up('Control')
		expect(await scrolled(page)).toBe(0)

		// What a trackpad sends for one step of a pinch: a small part of a notch, with ctrlKey
		await page.frames()[1].evaluate(() => {
			const canvas = document.querySelector('canvas')!
			canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 6.4, ctrlKey: true, clientX: 640, clientY: 240, bubbles: true, cancelable: true }))
		})
		expect(await settled() / before).toBeCloseTo(0.95 ** -0.64, 3)
	})

	test.describe('on a phone', () => {
		test.use({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })

		/** Move fingers over the screen as a browser hears them, scrolling included */
		async function swipe(page: Page, from: { x: number, y: number }[], step: (i: number, finger: number) => { x: number, y: number }) {
			const touch = await page.context().newCDPSession(page)
			await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: from })
			for (let i = 1; i <= 10; i++) {
				await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: from.map(({ x, y }, finger) => ({ x: x + step(i, finger).x, y: y + step(i, finger).y })) })
				await page.waitForTimeout(16)
			}
			await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
			await page.waitForTimeout(500)
		}

		test('a swipe up scrolls the page, one sideways turns the model, and two fingers zoom', async ({ page }) => {
			await openHost(page)
			const before = await camera(page)

			await swipe(page, [{ x: 195, y: 300 }], (i) => ({ x: 0, y: -20 * i }))
			const there = await scrolled(page)
			expect(there).toBeGreaterThan(100)

			await swipe(page, [{ x: 100, y: 200 }], (i) => ({ x: 15 * i, y: 3 * i }))
			expect(await scrolled(page)).toBe(there)
			const turned = await camera(page)
			expect(Math.abs(turned.azimuth - before.azimuth)).toBeGreaterThan(0.2)

			await swipe(page, [{ x: 180, y: 200 }, { x: 210, y: 200 }], (i, finger) => ({ x: (finger ? 6 : -6) * i, y: -4 * i }))
			expect(await scrolled(page)).toBe(there)
			expect((await camera(page)).distance).toBeLessThan(turned.distance * 0.9)
		})

		test('two fingers move a drawing up and down', async ({ page }) => {
			await openHost(page, { id: 7502, name: 'plate.dxf', body: fs.readFileSync('tests/fixtures/drawings/plate.dxf') })
			const before = await camera(page)

			await swipe(page, [{ x: 150, y: 350 }, { x: 240, y: 350 }], (i) => ({ x: 0, y: -12 * i }))

			expect(await scrolled(page)).toBe(0)
			const after = await camera(page)
			expect(after.y).toBeLessThan(before.y)
			expect(after.distance / before.distance).toBeCloseTo(1, 1)
		})
	})
})
