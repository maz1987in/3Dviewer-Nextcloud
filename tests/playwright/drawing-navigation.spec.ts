/**
 * Moving about a flat drawing, in the full viewer and in the light one: a drag slides the
 * sheet as in a CAD program or a map, and never tilts it, the wheel zooms on what is under
 * the pointer, and a model is still turned as before.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

const PLATE = { id: 9901, name: 'plate.dxf', body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/drawings/plate.dxf')) }
const FULL = { user: 'alice', openPanel: false }
const LIGHT = { user: null, publicToken: 'nav', lite: true }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** The camera, what it looks at, and the point of the sheet under a place on the page */
const view = (page: Page, at = { x: 0, y: 0 }) => page.evaluate(({ x, y }) => {
	const lite = (document.querySelector('#threedviewer-public') as any)?._vnode.component.subTree.component.proxy
	const full = (window as any).__THREEDVIEWER_APP?.$.subTree.component.proxy.$refs.viewer
	const camera = lite ? lite.camera : full.camera.camera.value
	const controls = lite ? lite.controls : full.camera.controls.value
	const sheet = lite ? lite.linkModel : full.modelRoot
	sheet.updateWorldMatrix(true, true)
	camera.updateMatrixWorld()
	const direction = camera.position.clone().set(0, 0, -1).transformDirection(camera.matrixWorld)
	const rect = controls.domElement.getBoundingClientRect()
	const far = camera.position.clone().set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2, 0.5).unproject(camera).sub(camera.position)
	const under = camera.position.clone().addScaledVector(far, -camera.position.z / far.z)
	return { direction: direction.toArray(), target: controls.target.toArray(), position: camera.position.toArray(), under: under.toArray(), near: camera.near }
}, at)

const drag = async (page: Page, by: { x: number, y: number }, from = { x: 640, y: 400 }) => {
	await page.mouse.move(from.x, from.y)
	await page.mouse.down()
	await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 4 })
	await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 4 })
	await page.mouse.up()
	// Past the damping
	await page.waitForTimeout(1500)
}
const facing = (direction: number[]) => direction.forEach((v, i) => expect(v).toBeCloseTo([0, 0, -1][i], 5))

for (const [name, viewer] of Object.entries({ full: FULL, light: LIGHT })) {
	test(`a drag slides a drawing (${name} viewer)`, async ({ page }) => {
		const { errors } = await openViewer(page, server.url, PLATE, viewer)
		const before = await view(page)
		facing(before.direction)

		await drag(page, { x: 200, y: 60 })

		const after = await view(page)
		facing(after.direction)
		// The sheet goes with the pointer, so what is looked at goes the other way
		expect(after.target[0]).toBeLessThan(before.target[0] - 5)
		expect(after.target[1]).toBeGreaterThan(before.target[1] + 1)
		expect(after.target[2]).toBeCloseTo(before.target[2], 5)
		expect(errors).toEqual([])
	})

	test(`the wheel zooms on what is under the pointer, however close (${name} viewer)`, async ({ page }) => {
		await openViewer(page, server.url, PLATE, viewer)
		const at = { x: 860, y: 230 }
		const before = await view(page, at)
		await page.mouse.move(at.x, at.y)
		for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -500)
		await page.waitForTimeout(500)

		const after = await view(page, at)
		facing(after.direction)
		expect(after.under[0]).toBeCloseTo(before.under[0], 1)
		expect(after.under[1]).toBeCloseTo(before.under[1], 1)
		// Closer by far, still in front of the sheet, which is not cut off by the near plane
		expect(after.position[2]).toBeLessThan(before.position[2] / 50)
		expect(after.position[2]).toBeGreaterThan(after.near)
		expect(after.target[2]).toBeCloseTo(before.target[2], 5)
	})

	test(`a model still turns (${name} viewer)`, async ({ page }) => {
		await openViewer(page, server.url, { id: 9902, name: 'cube.stl', body: stlCube(20) }, { ...viewer, ...(viewer.publicToken ? { publicToken: 'nav-cube' } : {}) } as any)
		const before = await view(page)
		await drag(page, { x: 200, y: 0 })
		const after = await view(page)
		expect(Math.abs(after.direction[0] - before.direction[0])).toBeGreaterThan(0.2)
		after.target.forEach((v, i) => expect(v).toBeCloseTo(before.target[i], 5))
	})
}

test('a view link made of a tilted drawing opens on the same place, seen from the front', async ({ page }) => {
	const view1 = `1.${Buffer.from(JSON.stringify({ c: { p: [60, 40, 50], t: [30, 20, 0], z: 1, o: 0 } })).toString('base64url')}`
	await openViewer(page, server.url, PLATE, { ...LIGHT, publicToken: 'nav-link', query: `view=${view1}` })
	const { direction, target, position } = await view(page)
	facing(direction)
	expect(position[0]).toBeCloseTo(target[0], 5)
	expect(position[1]).toBeCloseTo(target[1], 5)
})

test('Reset view stops a drawing that still glides, and Auto-Rotate off leaves the drag sliding', async ({ page }) => {
	await openViewer(page, server.url, PLATE, FULL)
	const before = await view(page)
	await page.mouse.move(640, 400)
	await page.mouse.down()
	await page.mouse.move(840, 430, { steps: 3 })
	await page.mouse.up()
	await page.keyboard.press('r')
	await page.waitForTimeout(1000)
	const reset = await view(page)
	reset.position.forEach((v, i) => expect(v).toBeCloseTo(before.position[i], 3))

	const toggle = () => page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.toggleAutoRotate())
	await toggle()
	await page.waitForTimeout(300)
	await toggle()
	await drag(page, { x: 100, y: 0 })
	facing((await view(page)).direction)
})

test('the controller slides a drawing: no Rotate mode, and its keys and zoom keep it flat', async ({ page }) => {
	await openViewer(page, server.url, PLATE, FULL)
	const before = await view(page)
	await expect(page.getByRole('button', { name: 'Rotate mode' })).toBeDisabled()
	const ring = page.getByRole('application', { name: /^Pan the view/ })
	await ring.focus()
	await page.keyboard.down('ArrowRight')
	// It slides a little with each frame, and a busy machine draws few of them
	await expect.poll(async () => Math.abs((await view(page)).target[0] - before.target[0])).toBeGreaterThan(0.1)
	await page.keyboard.up('ArrowRight')
	await page.getByRole('button', { name: 'Zoom in' }).click()
	await page.waitForTimeout(300)
	const after = await view(page)
	facing(after.direction)
	expect(Math.abs(after.target[0] - before.target[0])).toBeGreaterThan(0.1)
	expect(after.position[2]).toBeLessThan(before.position[2])

	await page.getByRole('button', { name: 'Recentre view' }).click()
	await page.waitForTimeout(300)
	const middle = await view(page)
	middle.target.forEach((v, i) => expect(v).toBeCloseTo(before.target[i], 4))
	expect(middle.position[2]).toBeCloseTo(after.position[2], 4)
})

test('beside a model that is not flat, a drawing can be turned; alone again, it faces the reader', async ({ page }) => {
	await openViewer(page, server.url, PLATE, FULL)
	const steerBeside = (solid: boolean) => page.evaluate((other) => {
		// As the viewer tells the camera about the model it compares
		(window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.camera.steerBeside(other ? { traverse() {} } : null)
	}, solid)
	await steerBeside(true)
	await drag(page, { x: 150, y: 0 })
	expect(Math.abs((await view(page)).direction[0])).toBeGreaterThan(0.2)

	await steerBeside(false)
	await drag(page, { x: 20, y: 0 })
	facing((await view(page)).direction)
})

test('the transform tool turns a drawing in its plane only, and moves it as any model', async ({ page }) => {
	await openViewer(page, server.url, PLATE, FULL)
	const handles = (mode: string) => page.evaluate(async (to) => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		if (!viewer.transformGizmo.isActive.value) viewer.toggleTransformGizmo()
		viewer.setTransformMode(to)
		await new Promise((resolve) => setTimeout(resolve, 500))
		const names = new Set<string>()
		viewer.scene.traverse((node: any) => {
			// The picker's handles are the ones a pointer can take hold of
			if (node.isTransformControlsGizmo) node.picker[to].children.forEach((handle: any) => handle.visible && names.add(handle.name))
		})
		return [...names].sort()
	}, mode)
	expect(await handles('rotate')).toEqual(['Z'])

	// Seen from the front, the handle is the upper half of a ring around the drawing's middle
	const { x, y, reach } = await page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const camera = viewer.camera.camera.value
		const rect = viewer.camera.controls.value.domElement.getBoundingClientRect()
		let size = 0
		viewer.scene.traverse((node: any) => { if (node.isTransformControlsGizmo) size = node.gizmo.rotate.children[0].scale.x })
		const place = (at: any) => {
			at.project(camera)
			return { x: rect.left + ((at.x + 1) / 2) * rect.width, y: rect.top + ((1 - at.y) / 2) * rect.height }
		}
		const middle = place(viewer.modelRoot.position.clone())
		const top = place(viewer.modelRoot.position.clone().add({ x: 0, y: size / 2, z: 0 }))
		return { ...middle, reach: middle.y - top.y }
	})
	await page.mouse.move(x, y - reach)
	await page.waitForTimeout(300)
	await page.mouse.down()
	await page.mouse.move(x + reach / 2, y - reach, { steps: 4 })
	await page.mouse.move(x + reach, y - reach / 2, { steps: 4 })
	await page.mouse.up()
	const turn = await page.evaluate(() => {
		const { x: about, y: over, z } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.modelRoot.rotation
		return { about, over, z }
	})
	expect(Math.abs(turn.z)).toBeGreaterThan(0.1)
	expect(turn.about).toBeCloseTo(0, 6)
	expect(turn.over).toBeCloseTo(0, 6)
	facing((await view(page)).direction)

	expect(await handles('translate')).toEqual(expect.arrayContaining(['X', 'Y']))
})

test.describe('on a phone', () => {
	test.use({ hasTouch: true, viewport: { width: 412, height: 800 } })

	for (const [name, viewer] of Object.entries({ full: FULL, light: LIGHT })) {
		test(`one finger slides a drawing (${name} viewer)`, async ({ page }) => {
			await openViewer(page, server.url, PLATE, { ...viewer, ...(viewer.publicToken ? { publicToken: 'nav-phone' } : {}) } as any)
			const before = await view(page)
			// On the canvas, clear of the full viewer's controller and navigation
			const from = { x: 340, y: 250 }
			const touch = await page.context().newCDPSession(page)
			await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
			for (let i = 1; i <= 8; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x - i * 15, y: from.y }] })
			await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
			await page.waitForTimeout(1500)

			const after = await view(page)
			facing(after.direction)
			expect(after.target[0]).toBeGreaterThan(before.target[0] + 5)
		})
	}
})
