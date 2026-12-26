/**
 * The light viewer from the keyboard alone: on a public link and in an embed nothing else
 * turns the model for someone without a pointer. In Files the arrows change the file, so the
 * picture takes them only from whoever came to it with the keyboard.
 */
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { startServer, openViewer, stlCube, type Viewer } from './helpers/viewerServer'
import { openInFilesViewer } from './helpers/filesViewerHost'

const CUBE = { id: 7811, name: 'cube.stl', body: stlCube(10) }
const PLATE = { id: 7812, name: 'plate.dxf', body: readFileSync('tests/fixtures/drawings/plate.dxf') }
const EMBED: Viewer = { user: null, publicToken: 'keystok', embed: { shareUrl: 'https://cloud.example/s/keystok', downloadUrl: null } }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const picture = (page: Page) => page.locator('canvas.threedviewer-canvas')

/** Where the camera is, about what it looks at */
async function view(page: Page) {
	return page.evaluate(() => {
		const viewer = (document.querySelector('#threedviewer-public') as any)._vnode.component.subTree.component.proxy
		// Without the glide, a key's whole step is made at once
		viewer.controls.enableDamping = false
		const offset = viewer.camera.position.clone().sub(viewer.controls.target)
		const round = (value: number) => Number(value.toFixed(5))
		return {
			azimuth: round(Math.atan2(offset.x, offset.z)),
			height: round(offset.y / offset.length()),
			distance: round(offset.length()),
			target: viewer.controls.target.toArray().map(round),
		}
	})
}

/** Tab until the picture has the focus */
async function tabToPicture(page: Page) {
	for (let i = 0; i < 8; i++) {
		await page.keyboard.press('Tab')
		if (await picture(page).evaluate((canvas) => canvas === document.activeElement)) return
	}
	throw new Error('Tab never reached the picture')
}

test('the keys turn, move, zoom and frame an embedded model', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, CUBE, EMBED)
	const start = await view(page)

	// Elsewhere on the page the keys are not the model's
	await page.getByRole('link', { name: 'Open in Nextcloud' }).focus()
	await page.keyboard.press('ArrowLeft')
	expect(await view(page)).toEqual(start)

	await page.evaluate(() => (document.activeElement as HTMLElement).blur())
	await tabToPicture(page)
	await expect(page.getByRole('application', { name: /^cube\.stl\. Arrow keys turn the model/ })).toBeFocused()
	await expect(page.locator('.viewer-hint')).toContainText('Arrow keys turn the model')

	await page.keyboard.press('ArrowLeft')
	const turned = await view(page)
	expect(Math.abs(turned.azimuth - start.azimuth)).toBeGreaterThan(0.05)
	expect(turned.target).toEqual(start.target)

	await page.keyboard.press('ArrowUp')
	const tipped = await view(page)
	expect(Math.abs(tipped.height - start.height)).toBeGreaterThan(0.05)

	await page.keyboard.press('Shift+ArrowRight')
	expect((await view(page)).target).not.toEqual(start.target)

	await page.keyboard.press('+')
	const near = await view(page)
	expect(near.distance).toBeLessThan(start.distance * 0.95)
	await page.keyboard.press('-')
	await page.keyboard.press('-')
	expect((await view(page)).distance).toBeGreaterThan(start.distance)

	await page.keyboard.press('Home')
	const home = await view(page)
	expect(home.distance).toBeCloseTo(start.distance, 3)
	home.target.forEach((v: number, i: number) => expect(v).toBeCloseTo(start.target[i], 3))

	// No trap: Tab goes on, and the picture lets go of the keys
	await page.keyboard.press('Tab')
	await expect(picture(page)).not.toBeFocused()
	await expect(page.locator('.viewer-hint')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('the arrows slide a drawing', async ({ page }) => {
	await openViewer(page, server.url, PLATE, { user: null, publicToken: 'keysdxf', lite: true })
	const start = await view(page)
	await tabToPicture(page)
	await expect(page.getByRole('application', { name: /^plate\.dxf\. Arrow keys move the drawing/ })).toBeFocused()

	await page.keyboard.press('ArrowLeft')
	const moved = await view(page)
	expect(moved.target[0]).toBeGreaterThan(start.target[0])
	expect(moved.azimuth).toBeCloseTo(0, 5)
	expect(moved.height).toBeCloseTo(0, 5)
})

test('in Files the arrows still change the file, except from a picture reached with Tab', async ({ page }) => {
	await openInFilesViewer(page, server.url, [CUBE, { ...CUBE, id: 7813, name: 'next.stl' }])
	const canvas = page.locator(`.viewer__file[data-id="${CUBE.id}"] canvas`)
	await expect(canvas).toHaveAttribute('tabindex', '0', { timeout: 20000 })
	// Files gives the whole path; the folders are not read out
	await expect(canvas).toHaveAttribute('aria-label', /^cube\.stl\. Arrow keys turn the model/)
	await page.evaluate(() => {
		(window as any).__keys = []
		// Where Nextcloud's viewer listens
		window.addEventListener('keydown', (event) => (window as any).__keys.push(event.key))
	})
	const heard = () => page.evaluate(() => (window as any).__keys.splice(0))

	const box = (await canvas.boundingBox())!
	await page.mouse.move(box.x + 300, box.y + 300)
	await page.mouse.down()
	await page.mouse.move(box.x + 400, box.y + 320, { steps: 3 })
	await page.mouse.up()
	await page.keyboard.press('ArrowRight')
	expect(await heard()).toEqual(['ArrowRight'])

	await page.evaluate(() => (document.activeElement as HTMLElement).blur())
	for (let i = 0; i < 12 && !(await canvas.evaluate((c) => c === document.activeElement)); i++) await page.keyboard.press('Tab')
	await heard()
	for (const key of ['ArrowRight', 'Escape', 'Alt+ArrowLeft', 'x']) await page.keyboard.press(key)
	expect(await heard()).toEqual(['Escape', 'Alt', 'ArrowLeft', 'x'])
})
