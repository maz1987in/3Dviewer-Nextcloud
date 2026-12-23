/**
 * Working with notes in the viewer: placing them, finding them, and not losing what was
 * written, against a stand-in for the notes routes.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer } from './helpers/viewerServer'
import { annotation, distance, middle, openWithNotes, reply, turnOn } from './helpers/notesServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })
test.setTimeout(90_000)

const viewerOf = '__THREEDVIEWER_APP'
const cameraAt = (page: Page) => page.evaluate((key) => (window as any)[key].$.subTree.component.proxy.$refs.viewer.getViewState().camera.position, viewerOf)

/** Turn the model with the left button: from one point on it to another */
async function orbit(page: Page) {
	const { x, y } = await middle(page)
	const before = await cameraAt(page)
	await page.mouse.move(x - 60, y)
	await page.mouse.down()
	await page.mouse.move(x + 10, y + 10, { steps: 10 })
	await page.mouse.up()
	await expect.poll(() => cameraAt(page)).not.toEqual(before)
}

test.describe('turning the model with a tool on', () => {
	test('adds no note; a click does', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, [])
		await turnOn(page, /^Annotation/)
		await orbit(page)
		await expect(page.locator('.annotation-item')).toHaveCount(0)
		expect(sent).toEqual([])

		const { x, y } = await middle(page)
		await page.mouse.click(x, y)
		await expect(page.locator('.annotation-item')).toHaveCount(1)
		await expect.poll(() => sent.length).toBe(1)
	})

	test('takes no measuring point; clicks do', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, [])
		await turnOn(page, /^Measure/)
		await orbit(page)
		await orbit(page)
		await expect(page.locator('.measurement-item')).toHaveCount(0)

		const { x, y } = await middle(page)
		await page.mouse.click(x - 20, y)
		await page.mouse.click(x + 20, y)
		await expect(page.locator('.measurement-item')).toHaveCount(1)
		await expect.poll(() => sent.length).toBe(1)
	})
})

/** Whether each note's marker is drawn, by the note's id: every part of it */
const drawn = (page: Page) => page.evaluate((key) => {
	const viewer = (window as any)[key].$.subTree.component.proxy.$refs.viewer
	return Object.fromEntries(viewer.annotation.annotations.value.map((a: any) => [a.meta.noteId, a.pointMesh.visible && a.textMesh.visible]))
}, viewerOf)

test.describe('a link to a note', () => {
	const NOTES = () => [annotation(1, 'Hole'), distance(2, { replies: [reply(9, 'Is this right?')] }), annotation(3, 'Edge', { state: 'resolved' })]

	test('to a distance opens Measurements at it, with its thread, and a click measures nothing until asked to', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, NOTES(), { query: 'note=2' })
		const card = page.locator('.measurement-overlay .measurement-item.is-highlighted')
		await expect(card).toHaveCount(1)
		await expect(card).toBeFocused()
		await expect(card.locator('.note-reply-text')).toHaveText('Is this right?')

		const { x, y } = await middle(page)
		const picked = () => page.evaluate((key) => (window as any)[key].$.subTree.component.proxy.$refs.viewer.measurement.points.value.length, viewerOf)
		await page.mouse.click(x - 10, y)
		expect(await picked()).toBe(0)
		await page.getByRole('button', { name: 'Add measurements' }).click()
		await page.mouse.click(x - 10, y)
		await expect.poll(picked).toBe(1)
		expect(sent).toEqual([])
	})

	test('to a resolved note shows where it is, while it is the one linked', async ({ page }) => {
		await openWithNotes(page, server.url, NOTES(), { query: 'note=3' })
		await expect(page.locator('.annotation-item.is-highlighted')).toHaveCount(1)
		await expect.poll(() => drawn(page)).toEqual({ 1: true, 3: true })
		// Working on another note ends it
		await page.locator('.annotation-item[data-note-id="1"] .canvas-panel-card-title').click()
		await expect.poll(() => drawn(page)).toEqual({ 1: true, 3: false })
	})
})
