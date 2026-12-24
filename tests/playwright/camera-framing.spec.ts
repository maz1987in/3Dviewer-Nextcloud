/**
 * What the camera shows of a model, in the built app: all of it on a phone, in the full
 * viewer and on a public link, and the same tools working in orthographic, whose camera is
 * another one than the viewer starts with.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

const CUBE = { id: 6101, name: 'cube.stl', body: stlCube(20) }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** The camera, and how far from the middle of the screen the shown models reach: 1 is the edge */
const view = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const camera = viewer.camera.camera.value
	camera.updateMatrixWorld(true)
	const Vector3 = camera.position.constructor
	let [x, y, z] = [0, 0, 0]
	// Not the gizmo's own handles, which are in the scene too
	const shown = viewer.scene.children.filter((child: any) => !child.isTransformControlsRoot)
	shown.forEach((each: any) => each.traverse((child: any) => {
		if (!child.isMesh) return
		const at = child.geometry.attributes.position
		for (let i = 0; i < at.count; i++) {
			const corner = new Vector3().fromBufferAttribute(at, i).applyMatrix4(child.matrixWorld).project(camera)
			;[x, y, z] = [Math.max(x, Math.abs(corner.x)), Math.max(y, Math.abs(corner.y)), Math.max(z, Math.abs(corner.z))]
		}
	}))
	return { orthographic: !!camera.isOrthographicCamera, position: camera.position.toArray(), zoom: camera.zoom, x, y, z }
})

const orthographic = async (page: Page) => {
	await page.locator('.slide-out-panel').getByRole('button', { name: /Perspective/ }).click()
	await expect.poll(async () => (await view(page)).orthographic).toBe(true)
}

test('a cube is whole on a phone, as it opens, fitted, and after the phone is turned', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 })
	// Nextcloud's layout gives the viewer the height of the screen; on this page it has its smallest
	await page.addInitScript(() => {
		const sheet = new CSSStyleSheet()
		sheet.replaceSync('#viewer-wrapper { height: 100vh !important; }')
		document.adoptedStyleSheets = [sheet]
	})
	await openViewer(page, server.url, CUBE, { user: 'alice', openPanel: false })
	const canvas = await page.evaluate(() => {
		const { clientWidth: width, clientHeight: height } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.renderer.domElement
		return { width, height }
	})
	expect(canvas.height).toBeGreaterThan(canvas.width * 1.5)
	expect((await view(page)).x).toBeLessThan(0.95)
	await page.keyboard.press('f')
	expect((await view(page)).x).toBeLessThan(0.95)
	await page.keyboard.press('r')
	expect((await view(page)).x).toBeLessThan(0.95)

	await page.setViewportSize({ width: 844, height: 390 })
	await page.keyboard.press('r')
	await page.setViewportSize({ width: 390, height: 844 })
	await expect.poll(async () => (await view(page)).x).toBeLessThan(0.95)
})

test('a public link shows a cube whole on a phone, and after it is turned', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 })
	await openViewer(page, server.url, CUBE, { user: null, publicToken: 'phone', lite: true })
	// The columns at the left and right edges hold background only: the canvas's colour at its corner
	const edges = () => page.locator('.threedviewer-canvas').evaluate((element) => {
		const canvas = element as HTMLCanvasElement
		const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height })
		const context = copy.getContext('2d')!
		context.drawImage(canvas, 0, 0)
		const column = (x: number) => {
			const data = context.getImageData(x, 0, 1, canvas.height).data
			const { data: corner } = context.getImageData(0, 0, 1, 1)
			let ink = 0
			for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - corner[0]) > 60) ink++
			return ink / canvas.height
		}
		return Math.max(column(2), column(canvas.width - 3))
	})
	await expect.poll(edges).toBeLessThan(0.1)
	await page.setViewportSize({ width: 844, height: 390 })
	await page.waitForTimeout(300)
	await page.setViewportSize({ width: 390, height: 844 })
	await expect.poll(edges).toBeLessThan(0.1)
})

test('Fit to view brings back a model that was panned away', async ({ page }) => {
	await openViewer(page, server.url, CUBE, { user: 'alice', openPanel: false })
	for (let i = 0; i < 2; i++) {
		await page.mouse.move(600, 400)
		await page.mouse.down({ button: 'right' })
		await page.mouse.move(1200, 400, { steps: 8 })
		await page.mouse.up({ button: 'right' })
	}
	await expect.poll(async () => (await view(page)).x).toBeGreaterThan(1.5)
	await page.waitForTimeout(500)
	await page.keyboard.press('f')
	await expect.poll(async () => (await view(page)).x).toBeLessThan(0.95)
})

test('in orthographic, the controller zooms, Reset view undoes it, and a bookmark opens as it was saved', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, CUBE)
	await orthographic(page)
	const opened = await view(page)

	await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
	await expect.poll(async () => (await view(page)).zoom).toBeGreaterThan(opened.zoom * 1.05)
	// The gizmo's handles are drawn and picked with the camera in use
	expect(await page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		let same = false
		viewer.scene.traverse((child: any) => { if (child.type === 'TransformControlsPlane') same = child.camera === viewer.camera.camera.value })
		return same
	})).toBe(true)

	// Without the turn running on after the button is let go, for seconds at a few frames a second
	await page.evaluate(() => { (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.camera.controls.value.enableDamping = false })
	await page.mouse.move(700, 350)
	await page.mouse.down()
	await page.mouse.move(820, 320, { steps: 6 })
	await page.mouse.up()
	const chosen = await view(page)
	expect(Math.abs(chosen.position[0] - opened.position[0])).toBeGreaterThan(1)
	await page.getByRole('button', { name: /Save View/i }).click()
	await page.keyboard.press('r')
	await expect.poll(async () => (await view(page)).zoom).toBeCloseTo(opened.zoom, 4)

	await page.locator('.slide-out-panel').getByRole('button', { name: /Orthographic/ }).click()
	await page.locator('.bookmark-list .bookmark-name').last().click()
	await expect.poll(async () => (await view(page)).orthographic).toBe(true)
	const again = await view(page)
	expect(again.zoom).toBeCloseTo(chosen.zoom, 3)
	again.position.forEach((n: number, i: number) => expect(n).toBeCloseTo(chosen.position[i], 1))
	await expect(page.locator('.slide-out-panel').getByRole('button', { name: /Orthographic/ })).toBeVisible()
	expect(errors).toEqual([])
})

test('two versions compared in orthographic are both in view', async ({ page }) => {
	const listing = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/versions/owner-two-versions.xml'), 'utf8')
	await page.route('**/remote.php/dav/versions/**', (route) => route.request().method() === 'PROPFIND'
		? route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: listing })
		: route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(40) }))
	await openViewer(page, server.url, { ...CUBE, id: 5151 })
	await orthographic(page)
	await page.getByRole('button', { name: 'Compare with earlier version' }).click()
	await page.locator('.version-row').first().click()
	await expect(page.locator('.diff-table')).toBeVisible()
	await page.waitForTimeout(300)
	const { position, x, y, z } = await view(page)
	expect(position.every(Number.isFinite)).toBe(true)
	expect(Math.max(x, y, z)).toBeLessThan(1)
})
