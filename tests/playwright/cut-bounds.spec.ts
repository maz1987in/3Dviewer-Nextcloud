/**
 * Cross-Section measures what is shown: with Box's sliders all at zero nothing is cut away,
 * however the parts were moved, spread or joined by a second model.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const APP = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'

/** Two boxes, a small one beside a tall one, each a part */
function twoParts(): string {
	const box = (name: string, [x, y, z]: number[], [w, h, d]: number[], from: number) => [
		`o ${name}`,
		...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `v ${x + (i & 1 ? w : 0)} ${y + (i & 2 ? h : 0)} ${z + (i & 4 ? d : 0)}`),
		...['1 3 4 2', '5 6 8 7', '1 2 6 5', '3 7 8 4', '1 5 7 3', '2 4 8 6'].map((face) => `f ${face.split(' ').map((i) => Number(i) + from).join(' ')}`),
	].join('\n')
	return `${box('post', [0, 0, 0], [10, 40, 10], 0)}\n${box('foot', [12, 0, 0], [10, 10, 10], 8)}\n`
}
const PARTS = { id: 6501, name: 'parts.obj', body: twoParts() }
const CUBE = { id: 6502, name: 'cube.stl', body: stlCube(10) }

/** How many of the vertices of all models shown the cut takes away */
const cutAway = (page: Page) => page.evaluate(`(() => {
	const viewer = ${APP}.$refs.viewer
	const planes = viewer.renderer.clippingPlanes
	let cut = 0
	for (const model of [viewer.modelRoot, viewer.comparison?.comparisonModel?.value ?? viewer.comparisonModel]) {
		model?.updateMatrixWorld(true)
		model?.traverse((mesh) => {
			if (!mesh.isMesh) return
			const at = mesh.geometry.attributes.position
			for (let i = 0; i < at.count; i++) {
				const point = mesh.position.clone().fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld)
				if (planes.some((plane) => plane.distanceToPoint(point) < 0)) cut++
			}
		})
	}
	return { planes: planes.length, cut }
})()`)
const NOTHING = { planes: 6, cut: 0 }

async function boxCut(page: Page) {
	await page.evaluate(`${APP}.onToggleClipping(); ${APP}.onSetClippingMode('box')`)
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
}

test('spread parts are whole, whichever tool came first', async ({ page }) => {
	await openViewer(page, server.url, PARTS)
	await page.evaluate(`${APP}.$refs.viewer.explodedView.toggle()`)
	await page.waitForTimeout(100)
	await boxCut(page)
	await page.evaluate(`${APP}.$refs.viewer.explodedView.setFactor(1)`)
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	// A cut is where its slider puts it on what is shown: just past half way there is still something
	await page.evaluate(`${APP}.onSetClippingBoxOffset({ face: 'xMin', value: 0.5 })`)
	await expect.poll(async () => (await cutAway(page) as { cut: number }).cut).toBeGreaterThan(0)
	await page.evaluate(`${APP}.$refs.viewer.explodedView.toggle(); ${APP}.onResetClippingBox?.()`)
})

test('a model moved by hand, put back, or laid on another side is whole', async ({ page }) => {
	await openViewer(page, server.url, PARTS)
	await boxCut(page)
	await page.evaluate(`${APP}.$refs.viewer.toggleTransformGizmo()`)
	await page.evaluate(`(() => {
		const handles = ${APP}.$refs.viewer.scene.children.find((child) => child.isTransformControlsRoot).controls
		handles.object.position.x += 40
		handles.object.updateMatrixWorld(true)
		handles.dispatchEvent({ type: 'objectChange' })
	})()`)
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	await page.evaluate(`${APP}.$refs.viewer.resetTransform()`)
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	await page.evaluate(`${APP}.$refs.viewer.toggleTransformGizmo()`)

	await page.evaluate(`${APP}.$refs.viewer.togglePrintCheck()`)
	await page.waitForFunction(`${APP}.$refs.viewer.printCheck?.active`, null, { timeout: 20000 })
	await page.waitForTimeout(1500)
	const height = () => page.evaluate(`(() => { const root = ${APP}.$refs.viewer.modelRoot; return Math.round(root.rotation.x * 100) + Math.round(root.rotation.z * 100) + Math.round(root.rotation.y * 100) })()`)
	const stood = await height()
	await page.evaluate(`${APP}.$refs.viewer.printCheck.layBestSide()`)
	await expect.poll(height, { timeout: 20000 }).not.toBe(stood)
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	await page.evaluate(`${APP}.$refs.viewer.printCheck.undoLay()`)
	await expect.poll(height).toBe(stood)
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
})

test('a model compared is whole, beside the open one and over it', async ({ page }) => {
	const listing = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/versions/owner-two-versions.xml'), 'utf8')
	await page.route('**/remote.php/dav/versions/**', (route) => route.fulfill(route.request().method() === 'PROPFIND'
		? { status: 207, contentType: 'application/xml; charset=utf-8', body: listing }
		: { status: 200, contentType: 'application/octet-stream', body: stlCube(20) }))
	const { errors } = await openViewer(page, server.url, CUBE)
	await boxCut(page)
	await page.getByRole('button', { name: 'Compare with earlier version' }).click()
	await page.locator('.version-row').first().click()
	const overlay = page.getByRole('button', { name: 'Overlay' })
	await expect(overlay).toBeVisible()
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	await overlay.click()
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	await overlay.click()
	await expect.poll(() => cutAway(page)).toEqual(NOTHING)
	expect(errors).toEqual([])
})
