/**
 * Measuring a part as it was made: a click beside a corner measures from the corner, which is
 * marked under the pointer first.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const viewer = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer'

type Point = [number, number, number]

/**
 * A plate 60 × 30 × 5 with a hole 10 across at (15, 15) and one of 6 at (45, 15), as an STL:
 * its triangles say nothing of holes, or of which vertex is a corner.
 */
function plate(): string {
	const facets: Point[][] = []
	const quad = (a: Point, b: Point, c: Point, d: Point) => facets.push([a, b, c], [a, c, d])
	const sides = 48
	for (const [x0, r] of [[0, 5], [30, 3]]) {
		const [cx, cy] = [x0 + 15, 15]
		for (let i = 0; i < sides; i++) {
			const at = (k: number) => {
				const angle = (2 * Math.PI * k) / sides
				const [c, s] = [Math.cos(angle), Math.sin(angle)]
				const out = 15 / Math.max(Math.abs(c), Math.abs(s))
				return { inner: [cx + r * c, cy + r * s], outer: [cx + out * c, cy + out * s] }
			}
			const [one, two] = [at(i), at(i + 1)]
			const up = ([x, y]: number[], z: number): Point => [x, y, z]
			quad(up(one.inner, 5), up(one.outer, 5), up(two.outer, 5), up(two.inner, 5))
			quad(up(two.inner, 0), up(two.outer, 0), up(one.outer, 0), up(one.inner, 0))
			quad(up(one.inner, 0), up(one.inner, 5), up(two.inner, 5), up(two.inner, 0))
		}
	}
	quad([0, 0, 0], [60, 0, 0], [60, 0, 5], [0, 0, 5])
	quad([60, 0, 0], [60, 30, 0], [60, 30, 5], [60, 0, 5])
	quad([60, 30, 0], [0, 30, 0], [0, 30, 5], [60, 30, 5])
	quad([0, 30, 0], [0, 0, 0], [0, 0, 5], [0, 30, 5])
	return ['solid plate', ...facets.map((facet) => ['facet normal 0 0 0', 'outer loop', ...facet.map((p) => `vertex ${p.join(' ')}`), 'endloop', 'endfacet'].join('\n')), 'endsolid plate'].join('\n')
}
const PLATE = { id: 7811, name: 'plate.stl', body: plate() }

/** Where on the page a point of the model is seen. */
const seenAt = (page: Page, point: Point) => page.evaluate(`(() => {
	const v = ${viewer}
	const root = v.modelRoot
	root.updateMatrixWorld(true)
	let mesh = null
	root.traverse((child) => { mesh ??= child.isMesh ? child : null })
	const at = mesh.localToWorld(root.position.clone().set(${point.join(',')})).project(v.camera.camera.value)
	const box = v.renderer.domElement.getBoundingClientRect()
	return [box.left + (at.x + 1) / 2 * box.width, box.top + (1 - at.y) / 2 * box.height]
})()`) as Promise<[number, number]>

/** Open the plate with Measure on, and the tools panel away. */
async function openMeasuring(page: Page) {
	const opened = await openViewer(page, server.url, PLATE, { user: 'alice' })
	await page.locator('.slide-out-panel').getByText('Measurement', { exact: true }).click()
	await page.click('[aria-label="Toggle tools panel"]')
	await expect(page.locator('.measurement-overlay')).toBeVisible()
	await expect(page.locator('.slide-out-panel')).toBeHidden()
	return opened
}

const marker = (page: Page) => page.evaluate(`(() => {
	const mark = ${viewer}.scene.getObjectByName('measurementSnap')
	return mark ? { 4: 'corner', 24: 'edge', 32: 'centre' }[mark.geometry.parameters.thetaSegments] : null
})()`)

test('an edge clicked near both its ends reads its real length, its corner marked before the click', async ({ page }, info) => {
	const { errors } = await openMeasuring(page)
	const overlay = page.locator('.measurement-overlay')
	await expect(overlay.getByTitle('Hold Shift to place a point freely.')).toHaveText('Click two points on the model to measure.')
	// For a mouse that is Shift, and the panel covers no more of the model than it has to
	await expect(overlay.getByLabel('Snap to corners and edges')).toBeHidden()

	const [ax, ay] = await seenAt(page, [0, 0, 5])
	const [bx, by] = await seenAt(page, [60, 0, 5])
	await page.mouse.move(ax + 4, ay - 4)
	await expect.poll(() => marker(page)).toBe('corner')
	await page.screenshot({ path: info.outputPath('corner.png') })
	await page.mouse.click(ax + 4, ay - 4)
	await page.mouse.click(bx - 4, by - 4)
	await expect(overlay.locator('.measurement-distance')).toHaveText('60.000 mm')

	// Away from every edge there is nothing to mark
	const [mx, my] = await seenAt(page, [30, 15, 5])
	await page.mouse.move(mx, my)
	await expect.poll(() => marker(page)).toBeNull()
	// On the rim of the hole: an edge, with no corners
	const [rx, ry] = await seenAt(page, [20, 15, 5])
	await page.mouse.move(rx + 2, ry)
	await expect.poll(() => marker(page)).toBe('edge')
	// Shift asks for the point itself, and the marker goes though the pointer rests
	await page.keyboard.down('Shift')
	await expect.poll(() => marker(page)).toBeNull()
	await page.keyboard.up('Shift')
	await expect.poll(() => marker(page)).toBe('edge')
	await page.screenshot({ path: info.outputPath('edge.png') })
	expect(errors).toEqual([])
})

/** A place on the wall of a hole that is seen: across the hole from the camera, under the rim. */
const seenWall = async (page: Page, [cx, cy]: [number, number], r: number) => {
	const [dx, dy] = await page.evaluate(`(() => {
		const v = ${viewer}
		let mesh = null
		v.modelRoot.traverse((child) => { mesh ??= child.isMesh ? child : null })
		const eye = mesh.worldToLocal(v.camera.camera.value.position.clone())
		const away = Math.hypot(${cx} - eye.x, ${cy} - eye.y)
		return [(${cx} - eye.x) / away, (${cy} - eye.y) / away]
	})()`) as [number, number]
	return seenAt(page, [cx + r * dx, cy + r * dy, 3.5])
}

test('holes read their diameters by the wall or the rim, are saved, and measure centre to centre', async ({ page }, info) => {
	const { errors } = await openMeasuring(page)
	const saved: { type: string, payload: { points: object[] } }[] = []
	page.on('request', (request) => {
		if (request.method() === 'POST' && /\/notes\b/.test(request.url())) { saved.push(request.postDataJSON()) }
	})
	const overlay = page.locator('.measurement-overlay')
	const readings = overlay.locator('.measurement-distance')
	await overlay.getByRole('button', { name: 'Diameter', exact: true }).click()
	const hint = overlay.getByRole('status')
	await expect(hint).toHaveText('Click the wall or the rim of a round hole or shaft.')

	// The flat of the plate is nothing round, and it says so
	await page.mouse.click(...await seenAt(page, [30, 15, 5]))
	await expect(hint).toHaveText('No round hole or shaft found there. Click its wall or its rim.')
	await expect(readings).toHaveCount(0)

	await page.mouse.click(...await seenWall(page, [15, 15], 5))
	await expect(readings).toHaveText(['Ø 10.000 mm'])
	await expect(hint).toHaveText('Click the wall or the rim of a round hole or shaft.')
	// The rim, clicked a little off it on the plate
	const [rx, ry] = await seenAt(page, [48, 15, 5])
	await page.mouse.click(rx + 2, ry)
	await expect(readings).toHaveText(['Ø 10.000 mm', 'Ø 6.000 mm'])
	await expect(overlay.locator('.canvas-panel-card-title')).toHaveText(['Diameter 1', 'Diameter 2'])
	await expect.poll(() => saved.map(({ type, payload }) => [type, payload.points.length])).toEqual([['diameter', 3], ['diameter', 3]])
	await page.screenshot({ path: info.outputPath('diameters.png') })

	await overlay.getByRole('button', { name: 'Distance', exact: true }).click()
	const [ax, ay] = await seenAt(page, [15, 15, 5])
	const [bx, by] = await seenAt(page, [45, 15, 5])
	await page.mouse.move(ax + 4, ay + 3)
	await expect.poll(() => marker(page)).toBe('centre')
	await page.mouse.click(ax + 4, ay + 3)
	await page.mouse.click(bx - 4, by + 3)
	await expect(readings).toHaveText(['Ø 10.000 mm', 'Ø 6.000 mm', '30.000 mm'])
	await page.screenshot({ path: info.outputPath('centres.png') })
	expect(errors).toEqual([])
})

test.describe('with a finger', () => {
	test.use({ hasTouch: true })

	test('a tap beside a corner measures from it, though nothing was marked first', async ({ page }) => {
		const { errors } = await openMeasuring(page)
		const [ax, ay] = await seenAt(page, [0, 0, 5])
		const [bx, by] = await seenAt(page, [60, 0, 5])
		// Further off than a mouse would be
		await page.touchscreen.tap(ax + 11, ay - 6)
		await page.touchscreen.tap(bx - 11, by - 8)
		await expect(page.locator('.measurement-distance')).toHaveText('60.000 mm')
		expect(await marker(page)).toBeNull()
		expect(errors).toEqual([])
	})
	test('a tap is a free point once snapping is turned off, which the panel shows', async ({ page }, info) => {
		const { errors } = await openMeasuring(page)
		const overlay = page.locator('.measurement-overlay')
		const snap = overlay.getByLabel('Snap to corners and edges')
		await expect(snap).toBeChecked()
		await page.screenshot({ path: info.outputPath('snap-toggle.png') })
		await overlay.getByText('Snap to corners and edges').tap()
		await expect(snap).not.toBeChecked()

		// Beside two corners 60 apart, where a tap reaches them otherwise
		const near: [number, number][] = [await seenAt(page, [1.5, 1.5, 5]), await seenAt(page, [58.5, 1.5, 5])]
		const distances = overlay.locator('.measurement-distance')
		for (const at of near) await page.touchscreen.tap(...at)
		await expect(distances).toHaveCount(1)
		expect(Math.abs(parseFloat(await distances.innerText()) - 57)).toBeLessThan(0.5)
		await snap.check()
		for (const at of near) await page.touchscreen.tap(...at)
		await expect(distances.last()).toHaveText('60.000 mm')
		// A hole's size is read from the hole, with nothing to snap to
		await overlay.getByRole('button', { name: 'Diameter', exact: true }).tap()
		await expect(snap).toBeHidden()
		expect(errors).toEqual([])
	})
})
