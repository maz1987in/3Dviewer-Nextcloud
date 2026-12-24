/**
 * Walk in the built app: looking around a room from inside and moving through it, by keys,
 * drags, fingers and the card's buttons, and turning the model again afterwards.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'
import { covered, nextcloudPage } from './helpers/nextcloudPage'

/** An OBJ in millimetres, Y up: a house of 12 by 9 m with a door in front, a wall inside and a table. */
function house() {
	const boxes = [
		[[0, -200, 0], [12000, 0, 9000]],
		[[0, 0, 0], [12000, 3000, 200]], [[0, 0, 0], [200, 3000, 9000]], [[11800, 0, 0], [12000, 3000, 9000]],
		[[0, 0, 8800], [5000, 3000, 9000]], [[7000, 0, 8800], [12000, 3000, 9000]],
		[[4000, 0, 0], [4200, 3000, 5000]],
		[[7000, 700, 3000], [9000, 800, 4000]], [[7900, 0, 3400], [8100, 700, 3600]],
	]
	const faces = [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]]
	return boxes.map(([a, b], i) => [
		`o box${i}`,
		...[[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((c) => `v ${c.map((far, axis) => (far ? b : a)[axis]).join(' ')}`),
		...faces.map((face) => `f ${face.map((v) => v + i * 8).join(' ')}`),
	].join('\n')).join('\n')
}
const HOUSE = { id: 9950, name: 'house.obj', body: house() }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** In metres: where the camera is, how far the point it turns round is, and how near it draws; and which way it looks */
const view = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const { camera } = viewer
	const metres = viewer.modelMillimetresPerUnit / 1000
	const eye = camera.camera.value
	eye.updateMatrixWorld()
	const direction = eye.position.clone().set(0, 0, -1).transformDirection(eye.matrixWorld)
	return {
		position: eye.position.toArray().map((v: number) => v * metres) as number[],
		direction: direction.toArray() as number[],
		ahead: eye.position.distanceTo(camera.controls.value.target) * metres,
		near: eye.near * metres,
		enabled: camera.controls.value.enabled as boolean,
	}
})
/** Stand in the doorway, looking in */
const standInDoor = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const metre = 1000 / viewer.modelMillimetresPerUnit
	const { camera } = viewer
	camera.camera.value.position.set(0, 1.8 * metre, 4.3 * metre)
	camera.controls.value.target.set(0, 1.8 * metre, 3.3 * metre)
	camera.controls.value.update()
})
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))
const card = (page: Page) => page.getByRole('group', { name: 'Walk' })
const row = (page: Page) => page.locator('.slide-out-panel').getByRole('button', { name: /^Walk/ })
const drag = async (page: Page, by: { x: number, y: number }) => {
	await page.mouse.move(620, 200)
	await page.mouse.down()
	await page.mouse.move(620 + by.x, 200 + by.y, { steps: 5 })
	await page.mouse.up()
	await page.waitForTimeout(400)
}
/** Hold a key until it has taken the camera that far: how long that takes is the machine's */
const walk = async (page: Page, key: string, metres = 0.3) => {
	const from = (await view(page)).position
	await page.keyboard.down(key)
	await expect.poll(async () => apart((await view(page)).position, from)).toBeGreaterThan(metres)
	await page.keyboard.up(key)
	await page.waitForTimeout(200)
}

test('W walks the way one looks, a drag looks around from there, and after Esc a drag turns the model', async ({ page }) => {
	const loaded: string[] = []
	page.on('request', (request) => loaded.push(request.url()))
	const { errors } = await openViewer(page, server.url, HOUSE)
	expect(loaded.filter((url) => /walker|WalkCard/.test(url))).toEqual([])
	await standInDoor(page)
	await row(page).click()
	await expect(card(page)).toBeVisible()
	await expect(row(page)).toHaveAttribute('aria-pressed', 'true')

	const door = await view(page)
	await walk(page, 'w', 0.8)
	const inside = await view(page)
	expect(inside.position[2]).toBeLessThan(door.position[2] - 0.7)
	expect(inside.position[1]).toBeCloseTo(door.position[1], 2)
	// Walls 10 cm away are drawn
	expect(inside.near).toBeLessThanOrEqual(0.1)

	await drag(page, { x: 300, y: 0 })
	const turned = await view(page)
	expect(apart(turned.position, inside.position)).toBeLessThan(0.001)
	expect(turned.direction[0]).toBeLessThan(-0.4)
	if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/desktop.png` })

	// S goes back, and does not open the statistics
	await walk(page, 's')
	expect(apart((await view(page)).position, turned.position)).toBeGreaterThan(0.3)
	await expect(page.locator('.model-stats-overlay')).toHaveCount(0)

	// Escape leaves it and nothing else: the tools panel stays
	const last = await view(page)
	await page.keyboard.press('Escape')
	await expect(card(page)).toHaveCount(0)
	await expect(page.locator('.slide-out-panel')).toBeVisible()
	expect(apart((await view(page)).position, last.position)).toBeLessThan(0.001)
	await drag(page, { x: 200, y: 0 })
	const orbited = await view(page)
	expect(apart(orbited.position, last.position)).toBeGreaterThan(0.1)
	expect(orbited.ahead).toBeCloseTo(last.ahead, 2)
	await page.keyboard.press('s')
	await expect(page.locator('.model-stats-overlay')).toBeVisible()
	expect(errors).toEqual([])
})

test('a link copied inside opens inside', async ({ page }) => {
	await openViewer(page, server.url, HOUSE)
	await standInDoor(page)
	await row(page).click()
	await expect(card(page)).toBeVisible()
	await walk(page, 'w', 0.8)
	const here = await view(page)
	const link = await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.getShareableViewLink())
	await openViewer(page, server.url, { ...HOUSE, id: 9951 }, { user: 'alice', query: `view=${new URL(link).searchParams.get('view')}` })
	const there = await view(page)
	expect(apart(there.position, here.position)).toBeLessThan(0.01)
	expect(apart(there.direction, here.direction)).toBeLessThan(0.01)
})

test('a view saved inside opens as it was saved, with the walls beside it, after the whole was shown', async ({ page }) => {
	await openViewer(page, server.url, HOUSE)
	await standInDoor(page)
	await row(page).click()
	await expect(card(page)).toBeVisible()
	await walk(page, 'w', 0.8)
	const here = await view(page)
	await page.locator('.slide-out-panel').getByRole('button', { name: 'Save View' }).click()
	await page.keyboard.press('r')
	await expect(card(page)).toHaveCount(0)
	expect((await view(page)).near).toBeGreaterThan(0.1)
	await page.locator('.slide-out-panel').getByRole('button', { name: /^View 1/ }).first().click()
	await page.waitForTimeout(300)
	const there = await view(page)
	expect(apart(there.position, here.position)).toBeLessThan(0.01)
	expect(there.near).toBeLessThanOrEqual(0.1)
})

test('left where it was started, or anywhere outside, the model turns and zooms as before', async ({ page }) => {
	await openViewer(page, server.url, HOUSE)
	const opening = await view(page)
	await row(page).click()
	await expect(card(page)).toBeVisible()
	// From the speed too, where the tools panel would otherwise take Escape
	await card(page).getByRole('slider', { name: 'Speed' }).focus()
	await page.keyboard.press('ArrowRight')
	await page.keyboard.press('Escape')
	await expect(card(page)).toHaveCount(0)
	await expect(page.locator('.slide-out-panel')).toBeVisible()
	expect((await view(page)).ahead).toBeCloseTo(opening.ahead, 3)

	await row(page).click()
	await expect(card(page)).toBeVisible()
	await walk(page, 's', 0.5)
	await page.keyboard.press('Escape')
	await expect(card(page)).toHaveCount(0)
	const left = await view(page)
	expect(left.ahead).toBeGreaterThan(opening.ahead * 0.8)
	await drag(page, { x: 200, y: 0 })
	const turned = await view(page)
	expect(turned.ahead).toBeCloseTo(left.ahead, 2)
	if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/outside.png` })
})

test('the orthographic view chosen while walking shows the model as large as it was', async ({ page }) => {
	await openViewer(page, server.url, HOUSE)
	const projection = page.locator('.slide-out-panel').getByRole('button', { name: /^(Perspective|Orthographic)/ })
	const zoom = () => page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.camera.camera.value.zoom)
	await projection.click()
	await page.waitForTimeout(300)
	const usual = await zoom()
	await projection.click()
	await row(page).click()
	await expect(card(page)).toBeVisible()
	await projection.click()
	await expect(card(page)).toHaveCount(0)
	expect(await zoom() / usual).toBeCloseTo(1, 1)
})

test('Reset view ends it, and what else uses the camera is turned off to start it', async ({ page }) => {
	await openViewer(page, server.url, HOUSE)
	const opening = await view(page)
	const tools = page.locator('.slide-out-panel')
	await tools.getByRole('button', { name: /Auto-Rotate/ }).click()
	await tools.getByRole('button', { name: 'Perspective' }).click()
	await row(page).click()
	await expect(card(page)).toBeVisible()
	await expect(tools.getByRole('button', { name: 'Auto-Rotate Off' })).toBeVisible()
	await expect(tools.getByRole('button', { name: 'Perspective' })).toBeVisible()
	await walk(page, 'w')
	await page.keyboard.press('r')
	await expect(card(page)).toHaveCount(0)
	const after = await view(page)
	expect(apart(after.position, opening.position)).toBeLessThan(0.001)
	expect(after.near).toBeCloseTo(opening.near, 3)
	expect(after.enabled).toBe(true)

	// And turned on while walking, it ends that
	await row(page).click()
	await expect(card(page)).toBeVisible()
	await tools.getByRole('button', { name: /Auto-Rotate/ }).click()
	await expect(card(page)).toHaveCount(0)
})

test('the card: buttons to hold, a step by the keyboard, the speed, and the focus back as it closes', async ({ page }) => {
	await openViewer(page, server.url, HOUSE)
	await standInDoor(page)
	await row(page).click()
	const forward = card(page).getByRole('button', { name: 'Move forward' })
	await expect(forward).toBeVisible()
	const box = (await forward.boundingBox())!
	const start = await view(page)
	await page.mouse.move(box.x + 10, box.y + 10)
	await page.mouse.down()
	await expect.poll(async () => (await view(page)).position[2]).toBeLessThan(start.position[2] - 0.2)
	await page.mouse.up()
	await page.waitForTimeout(200)
	const held = await view(page)
	await page.waitForTimeout(300)
	expect(apart((await view(page)).position, held.position)).toBeLessThan(0.001)

	await forward.focus()
	await page.keyboard.press('Enter')
	const step = apart((await view(page)).position, held.position)
	expect(step).toBeGreaterThan(0.3)
	await card(page).getByRole('slider', { name: 'Speed' }).fill('2')
	await expect(card(page)).toContainText('2×')
	const before = await view(page)
	await forward.focus()
	await page.keyboard.press('Enter')
	expect(apart((await view(page)).position, before.position) / step).toBeCloseTo(2, 1)

	await card(page).getByRole('button', { name: 'Stop walking' }).click()
	await expect(card(page)).toHaveCount(0)
	await expect(row(page)).toBeFocused()
})

test('on a French keyboard the same places walk, and the card shows what is on them', async ({ page }) => {
	await page.addInitScript(() => Object.defineProperty(navigator, 'keyboard', {
		value: { getLayoutMap: async () => new Map([['KeyW', 'z'], ['KeyA', 'q'], ['KeyS', 's'], ['KeyD', 'd'], ['KeyQ', 'a'], ['KeyE', 'e']]) },
	}))
	await openViewer(page, server.url, HOUSE)
	await standInDoor(page)
	await row(page).click()
	await expect(card(page)).toContainText('Move with Z Q S D or the arrow keys, A and E go down and up')
	const door = await view(page)
	await walk(page, 'z')
	expect((await view(page)).position[2]).toBeLessThan(door.position[2] - 0.2)
	if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/french.png` })
})

test('is offered for an IFC model and not for a small part', async ({ page }) => {
	await openViewer(page, server.url, { id: 9952, name: 'part.stl', body: stlCube(40) })
	await expect(page.locator('.slide-out-panel').getByRole('button', { name: 'Reset View' })).toBeVisible()
	await expect(row(page)).toHaveCount(0)
	await openViewer(page, server.url, { id: 9953, name: 'two-walls.ifc', body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/two-walls.ifc')) })
	await expect(row(page)).toBeVisible()
})

test.describe('on a phone', () => {
	test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

	test('one finger looks, two move, and the card is clear of everything', async ({ page }) => {
		await nextcloudPage(page)
		const { errors } = await openViewer(page, server.url, HOUSE)
		await standInDoor(page)
		await row(page).click()
		await expect(card(page)).toBeVisible()
		// The tools panel gives it the room
		await expect(page.locator('.slide-out-panel')).toHaveCount(0)
		await expect(card(page)).toContainText('Drag with one finger to look around')
		expect(await covered(page, '.walk-card button')).toEqual([])

		const client = await page.context().newCDPSession(page)
		const touch = (type: string, points: number[][]) => client.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
		const start = await view(page)
		await touch('touchStart', [[200, 400]])
		for (let x = 190; x >= 100; x -= 10) await touch('touchMove', [[x, 400]])
		await touch('touchEnd', [])
		await page.waitForTimeout(300)
		const looked = await view(page)
		expect(apart(looked.position, start.position)).toBeLessThan(0.001)
		expect(looked.direction[0]).toBeGreaterThan(0.2)

		await touch('touchStart', [[150, 300], [250, 300]])
		for (let y = 310; y <= 450; y += 10) await touch('touchMove', [[150, y], [250, y]])
		await touch('touchEnd', [])
		await page.waitForTimeout(300)
		const moved = await view(page)
		const way = moved.position.map((v, i) => v - looked.position[i])
		// Drawn down, the model comes nearer: along the way one looks
		expect(way.reduce((sum, v, i) => sum + v * looked.direction[i], 0)).toBeGreaterThan(0.5)
		expect(apart(moved.direction, looked.direction)).toBeLessThan(0.05)
		if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/phone.png` })

		// Turning the model again, with the controls' own fingers
		await card(page).getByRole('button', { name: 'Stop walking' }).tap()
		await expect(card(page)).toHaveCount(0)
		await touch('touchStart', [[200, 400]])
		for (let x = 190; x >= 100; x -= 10) await touch('touchMove', [[x, 400]])
		await touch('touchEnd', [])
		await page.waitForTimeout(500)
		expect(apart((await view(page)).position, moved.position)).toBeGreaterThan(0.05)
		expect(errors).toEqual([])
	})
	test('held sideways, beside the tools panel, all of the card is on it', async ({ page }) => {
		await page.setViewportSize({ width: 844, height: 390 })
		await nextcloudPage(page)
		await openViewer(page, server.url, HOUSE)
		await row(page).click()
		await expect(card(page)).toBeVisible()
		expect(await covered(page, '.walk-card button')).toEqual([])
		const edge = (await card(page).boundingBox())!
		const rate = (await card(page).locator('.tdv-value').boundingBox())!
		expect(rate.x + rate.width).toBeLessThanOrEqual(edge.x + edge.width - 12)
		if (process.env.WALK_SHOTS) await page.screenshot({ path: `${process.env.WALK_SHOTS}/land.png` })
	})
})
