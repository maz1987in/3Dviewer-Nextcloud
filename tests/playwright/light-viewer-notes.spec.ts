/**
 * A model's shared notes on a public link, which opens in the light viewer: the visitor sees
 * that there are notes, and reads them with their states and replies, on the model and in a
 * list, changing none and learning nobody's name.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube, type Viewer } from './helpers/viewerServer'

const MODEL = { id: 7421, name: 'cube.stl', body: stlCube(10) }
const NOON = 1_800_000_000

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** Notes as PublicNotesController writes them: no authors, and every mention hidden */
const open = { author: null, createdAt: 1, updatedAt: 1, state: 'open', resolvedBy: null, resolvedAt: null, mentions: {}, replies: [] }
const EDGE = { ...open, id: 1, type: 'annotation', payload: { space: 'model', point: { x: 10, y: 10, z: 10 }, text: 'Round this corner' } }
const HOLE = {
	...open,
	id: 2,
	type: 'annotation',
	payload: { space: 'model', point: { x: 5, y: 5, z: 10 }, text: 'Hole @someone' },
	state: 'resolved',
	resolvedAt: NOON,
	replies: [{ id: 9, text: 'Done, @someone', author: null, createdAt: NOON, updatedAt: NOON, mentions: {} }],
}
const WIDTH = { ...open, id: 3, type: 'measurement', payload: { space: 'model', points: [{ x: 0, y: 0, z: 10 }, { x: 10, y: 0, z: 10 }] } }

const visitor = (extra: Partial<Viewer> = {}): Viewer => ({ user: null, publicToken: 'tok7421', lite: true, notes: [EDGE, HOLE, WIDTH], ...extra })
const button = (page: Page) => page.locator('.viewer-bottom-actions').getByRole('button', { name: /^Notes/ })
const list = (page: Page) => page.getByRole('region', { name: 'Notes' })

/** Keep what is written on the labels in the scene, which are drawn on canvases */
async function recordLabels(page: Page) {
	await page.addInitScript(() => {
		const painted: string[] = (window as any).__painted = []
		const original = CanvasRenderingContext2D.prototype.fillText
		CanvasRenderingContext2D.prototype.fillText = function (text: string, ...rest: [number, number]) {
			painted.push(String(text))
			return original.call(this, text, ...rest)
		}
	})
	return () => page.evaluate(() => (window as any).__painted as string[])
}

test('a visitor reads the notes, their states and replies, and can change none', async ({ page }) => {
	const labels = await recordLabels(page)
	const writes: string[] = []
	page.on('request', (request) => { if (request.method() !== 'GET') writes.push(`${request.method()} ${request.url()}`) })
	const { errors } = await openViewer(page, server.url, MODEL, visitor())

	await expect(button(page)).toHaveText(/Notes\s*3/)
	await expect(list(page)).toHaveCount(0)
	await button(page).click()

	await expect(button(page)).toHaveAttribute('aria-expanded', 'true')
	const card = (id: number) => list(page).locator(`[data-note-id="${id}"]`)
	await expect(card(1)).toContainText('Round this corner')
	await expect(card(2)).toContainText('Hole @someone')
	await expect(card(2).locator('.note-thread-badge')).toHaveText('Resolved')
	await expect(card(2).locator('.note-reply-text')).toHaveText('Done, @someone')
	await expect(card(2).locator('.note-reply-author')).toHaveCount(0)
	await expect(card(3)).toContainText('10.000 mm')
	// On the model too
	expect(await labels()).toEqual(expect.arrayContaining(['Round this corner', '10.000 mm']))

	await expect(list(page).locator('textarea, input:not([type="checkbox"])')).toHaveCount(0)
	await expect(list(page).getByRole('button', { name: /Resolve$|Reopen|Reply|Edit|Delete/ })).toHaveCount(0)

	await list(page).locator('[data-filter="resolved"]').click()
	await expect(card(1)).toBeHidden()
	await expect(card(2)).toBeVisible()

	await button(page).click()
	await expect(list(page)).toHaveCount(0)
	expect(writes).toEqual([])
	expect(errors).toEqual([])
})

test('coming near a note shows the model there, not a marker and label as large as it', async ({ page }) => {
	await openViewer(page, server.url, MODEL, visitor({ notes: [EDGE] }))
	await button(page).click()
	await expect(list(page)).toBeVisible()
	/** The heights of the note's marker and label on the page, in px, with the view this far from it */
	const heights = (distance: number) => page.evaluate(async (away) => {
		const mounted = [...document.querySelectorAll('*')].find((element) => (element as any).__vue_app__ && element.querySelector('.threedviewer-canvas')) as any
		const find = (vnode: any): any => {
			if (vnode?.component?.proxy?.$refs?.notes) return vnode.component.proxy
			const inside = [vnode?.component?.subTree, ...(Array.isArray(vnode?.children) ? vnode.children : [])].filter(Boolean)
			for (const child of inside) {
				const found = find(child)
				if (found) return found
			}
			return null
		}
		const viewer = find(mounted._vnode)
		const marker = viewer.scene.getObjectByName('annotationPoint')
		viewer.controls.target.copy(marker.position)
		viewer.camera.position.copy(marker.position).add({ x: 0, y: 0, z: away })
		await new Promise((resolve) => { setTimeout(resolve, 600) })
		let label: any = null
		viewer.scene.traverse((object: any) => { if (object.userData.isBillboard) label = object })
		const px = viewer.renderer.domElement.clientHeight / (2 * away * Math.tan(viewer.camera.fov * Math.PI / 360))
		return [marker.geometry.parameters.radius * 2 * marker.scale.x * px, label.geometry.parameters.height * label.scale.x * px]
	}, distance)

	const [marker, label] = await heights(1)
	expect(marker).toBeCloseTo(14, 0)
	expect(label).toBeGreaterThan(30)
	expect(label).toBeLessThan(34)
})

test('a measurement is read in the unit chosen for the file', async ({ page }) => {
	await openViewer(page, server.url, MODEL, visitor({ unit: 'in' }))
	await button(page).click()
	await expect(list(page).locator('[data-note-id="3"]')).toContainText('10.000 in')
})

test('one panel at a time: the model info gives way to the notes', async ({ page }) => {
	await openViewer(page, server.url, MODEL, visitor())
	const info = page.getByRole('button', { name: 'Model info' })
	await info.click()
	await expect(page.locator('.viewer-stats-panel')).toBeVisible()
	await button(page).click()
	await expect(list(page)).toBeVisible()
	await expect(page.locator('.viewer-stats-panel')).toHaveCount(0)
	await info.click()
	await expect(list(page)).toHaveCount(0)
	await expect(page.locator('.viewer-stats-panel')).toBeVisible()
})

test('on a phone the notes fit the screen', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 640 })
	await openViewer(page, server.url, MODEL, visitor({ notes: Array.from({ length: 12 }, (_, i) => ({ ...EDGE, id: i + 1 })) }))
	await button(page).click()
	const box = (await list(page).boundingBox())!
	expect(box.x).toBeGreaterThanOrEqual(0)
	expect(box.x + box.width).toBeLessThanOrEqual(360)
	expect(box.y).toBeGreaterThanOrEqual(0)
	await list(page).locator('[data-note-id="12"]').scrollIntoViewIfNeeded()
	await expect(list(page).locator('[data-note-id="12"]')).toBeInViewport()
})

test('a model without notes offers none', async ({ page }) => {
	const asked = page.waitForRequest(/\/public\/notes\/tok7421\/7421/)
	await openViewer(page, server.url, MODEL, visitor({ notes: [] }))
	await asked
	await page.waitForTimeout(300)
	await expect(button(page)).toHaveCount(0)
})

test('a frame on another website shows no notes, and does not ask for them', async ({ page }) => {
	const asked: string[] = []
	page.on('request', (request) => { if (request.url().includes('/notes/')) asked.push(request.url()) })
	await openViewer(page, server.url, MODEL, visitor({ lite: false, embed: { shareUrl: 'https://cloud.example/s/tok7421', downloadUrl: null } }))
	await page.waitForTimeout(500)
	await expect(button(page)).toHaveCount(0)
	expect(asked).toEqual([])
})
