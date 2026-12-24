/**
 * Working with notes in the viewer: placing them, finding them, and not losing what was
 * written, against a stand-in for the notes routes.
 */
import { test, expect, type Page } from '@playwright/test'
import http from 'http'
import type { AddressInfo } from 'net'
import { startServer, stlCube } from './helpers/viewerServer'
import { annotation, distance, middle, openWithNotes, reply, turnOn, type Sent } from './helpers/notesServer'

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

/** Where a point of the model is on the page */
const onPage = (page: Page, noteId: number) => page.evaluate(([key, id]) => {
	const viewer = (window as any)[key].$.subTree.component.proxy.$refs.viewer
	const { point } = viewer.annotation.annotations.value.find((a: any) => a.meta.noteId === id)
	const camera = viewer.camera.camera?.value ?? viewer.camera.camera
	const at = point.clone().project(camera)
	const box = [...document.querySelectorAll('canvas')].map((canvas) => canvas.getBoundingClientRect())
		.sort((a, b) => b.width * b.height - a.width * a.height)[0]
	return { x: box.left + (at.x + 1) / 2 * box.width, y: box.top + (1 - at.y) / 2 * box.height }
}, [viewerOf, noteId] as [string, number])

test.describe('the list and the model', () => {
	const TWELVE = () => Array.from({ length: 12 }, (_, i) => annotation(i + 1, `Hole ${i + 1}`))
	const card = (page: Page, id: number) => page.locator(`.canvas-panel-card[data-note-id="${id}"]`)

	test('a click on a marker opens its note, and places none', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, TWELVE())
		await turnOn(page, /^Annotation/)
		const { x, y } = await onPage(page, 9)
		await page.mouse.click(x, y)
		await expect(card(page, 9)).toHaveClass(/is-highlighted/)
		await expect(card(page, 9)).toBeFocused()
		await expect(card(page, 9).locator('.canvas-panel-card-title')).toBeInViewport()
		await expect(page.locator('.annotation-item')).toHaveCount(12)
		expect(sent).toEqual([])
	})

	test('a new note is ready to be written, wherever it is in the list', async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, TWELVE())
		await turnOn(page, /^Annotation/)
		const { x, y } = await middle(page)
		await page.mouse.click(x - 60, y)
		const field = page.locator('.annotation-item').nth(12).locator('.annotation-text-input')
		await expect(field).toBeFocused()
		await expect(field).toBeInViewport()
		await page.keyboard.type('Drill here')
		await expect(field).toHaveValue('Drill here')
		await expect.poll(() => sent.at(-1)?.body?.payload?.text).toBe('Drill here')
	})

	test('a card shows its place: the view moves there and keeps its direction', async ({ page }) => {
		await openWithNotes(page, server.url, [...TWELVE(), distance(20)])
		await turnOn(page, /^Annotation/)
		const view = () => page.evaluate((key) => (window as any)[key].$.subTree.component.proxy.$refs.viewer.getViewState().camera, viewerOf)
		const before = await view()
		await card(page, 4).getByRole('button', { name: 'Show on the model: Annotation 4' }).click()
		await expect(card(page, 4)).toHaveClass(/is-highlighted/)
		const centre = await middle(page)
		await expect.poll(async () => {
			const at = await onPage(page, 4)
			return Math.hypot(at.x - centre.x, at.y - centre.y)
		}).toBeLessThan(2)
		const after = await view()
		for (const axis of [0, 1, 2]) {
			expect(after.position[axis] - after.target[axis]).toBeCloseTo(before.position[axis] - before.target[axis], 1)
		}

		await turnOn(page, /^Measure/)
		await card(page, 20).getByRole('button', { name: 'Show on the model: Measurement 1' }).click()
		await expect(card(page, 20)).toHaveClass(/is-highlighted/)
	})

	test('coming near a note shows the model there, not a label as large as it', async ({ page }) => {
		await openWithNotes(page, server.url, [annotation(5, 'Hole')])
		// The label's height in px, as it is drawn
		const height = () => page.evaluate((key) => {
			const viewer = (window as any)[key].$.subTree.component.proxy.$refs.viewer
			const camera = viewer.camera.camera?.value ?? viewer.camera.camera
			const { textMesh: label, point } = viewer.annotation.annotations.value[0]
			const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
			const seen = 2 * camera.position.distanceTo(point) * Math.tan(camera.fov * Math.PI / 360)
			return label.geometry.parameters.height * label.scale.y / seen * canvas.clientHeight
		}, viewerOf)
		await turnOn(page, /^Annotation/)
		await card(page, 5).getByRole('button', { name: /^Show on the model/ }).click()
		const { x, y } = await middle(page)
		await expect.poll(async () => Math.hypot((await onPage(page, 5)).x - x, (await onPage(page, 5)).y - y)).toBeLessThan(2)
		await page.mouse.move(x, y)
		// One step at a time, and often: left to itself the poll slows to one a second
		await expect.poll(async () => {
			await page.mouse.wheel(0, -200)
			return page.evaluate((key) => {
				const viewer = (window as any)[key].$.subTree.component.proxy.$refs.viewer
				const camera = viewer.camera.camera?.value ?? viewer.camera.camera
				return camera.position.distanceTo(viewer.annotation.annotations.value[0].point)
			}, viewerOf)
		}, { timeout: 60_000, intervals: [50] }).toBeLessThan(3)
		// Sized to the model alone it would be over 50 px here
		await expect.poll(height).toBeLessThan(34)
		expect(await height()).toBeGreaterThan(30)
	})
})

test.describe('what was written', () => {
	const field = (page: Page, id: number) => page.locator(`.annotation-item[data-note-id="${id}"] .annotation-text-input`)
	const texts = (sent: Sent[]) => sent.filter((call) => call.method === 'PATCH').map((call) => call.body.payload.text)

	/** A server that keeps the texts it hears: what a page sends as it goes is past Playwright's routes by then */
	const listening = async () => {
		const heard: string[] = []
		const front = http.createServer(async (req, res) => {
			if (req.method === 'PATCH') {
				let body = ''
				for await (const chunk of req) body += chunk
				heard.push(JSON.parse(body).payload.text)
				res.end('{}')
				return
			}
			const answer = await fetch(new URL(req.url ?? '/', server.url))
			res.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') ?? '' })
			res.end(Buffer.from(await answer.arrayBuffer()))
		})
		await new Promise<void>((resolve) => { front.listen(0, '127.0.0.1', resolve) })
		return { front, heard, url: `http://127.0.0.1:${(front.address() as AddressInfo).port}/` }
	}

	test('just before the page is left is saved', async ({ page }) => {
		const { front, heard, url } = await listening()
		const { sent } = await openWithNotes(page, url, [annotation(1, 'Hole')])
		await turnOn(page, /^Annotation/)
		await field(page, 1).fill('Hole is 6 mm')
		expect(texts(sent)).toEqual([])
		await page.goto('about:blank')
		await expect.poll(() => [...heard, ...texts(sent)]).toEqual(['Hole is 6 mm'])
		front.close()
	})

	test('while an earlier save is still under way is saved when the page is left', async ({ page }) => {
		const { front, heard, url } = await listening()
		await openWithNotes(page, url, [annotation(1, 'Hole')])
		// A save the server never answers
		const held: string[] = []
		await page.route(/\/api\/notes\//, (route) => {
			if (route.request().method() !== 'PATCH') return route.fallback()
			held.push(route.request().postDataJSON().payload.text)
		})
		await turnOn(page, /^Annotation/)
		await field(page, 1).fill('Hole is 6 mm')
		await expect.poll(() => held).toEqual(['Hole is 6 mm'])
		await field(page, 1).fill('Hole is 6 mm, reamed to H7')
		// Past the wait for more typing: the text now waits for the save alone
		await page.waitForTimeout(1000)
		await page.goto('about:blank')
		await expect.poll(() => [...held, ...heard]).toContain('Hole is 6 mm, reamed to H7')
		front.close()
	})

	test('and refused once another file is open is still told of', async ({ page }) => {
		const notes = [annotation(1, 'Hole')]
		await openWithNotes(page, server.url, notes)
		await turnOn(page, /^Annotation/)
		notes[0].payload = { ...notes[0].payload, text: 'Hole, 6 mm as agreed' }
		await field(page, 1).fill('Hole is 7 mm')
		await page.route('**/apps/threedviewer/api/file/8590*', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(20) }))
		await page.evaluate((key) => (window as any)[key].$.subTree.component.proxy.onSelectFile({ id: 8590, name: 'other.stl' }), viewerOf)
		const toast = page.locator('.toast.error')
		await expect(toast).toContainText('Somebody else has changed this note, so your change was not saved.')
		await expect(toast).toContainText('Hole is 7 mm')
		expect(notes[0].payload.text).toBe('Hole, 6 mm as agreed')
	})

	test('and could not be saved makes the browser ask before the page is left', async ({ page }) => {
		await openWithNotes(page, server.url, [annotation(1, 'Hole')], { answer: ({ method }) => (method === 'PATCH' ? { status: 500 } : undefined) })
		await turnOn(page, /^Annotation/)
		await field(page, 1).fill('Hole is 6 mm')
		await expect(page.locator('.annotation-sync-pill')).toHaveText('Save failed')
		const asked = page.waitForEvent('dialog')
		page.close({ runBeforeUnload: true })
		const dialog = await asked
		expect(dialog.type()).toBe('beforeunload')
		await dialog.accept()
	})

	test('in a note somebody deleted meanwhile can be saved as a new note', async ({ page }) => {
		const notes = [annotation(1, 'Hole'), annotation(2, 'Edge')]
		const { sent } = await openWithNotes(page, server.url, notes)
		await turnOn(page, /^Annotation/)
		notes.splice(0, 1)
		await field(page, 1).fill('Hole is 6 mm')
		const card = page.locator('.annotation-item').first()
		await expect(card).toContainText('This note has been deleted, so your change was not saved.')
		await expect(field(page, 1)).toHaveValue('Hole is 6 mm')

		await card.getByRole('button', { name: 'Save as a new note' }).click()
		await expect(page.locator('.annotation-sync-pill')).toHaveText('Saved')
		expect(sent.at(-1)).toMatchObject({ method: 'POST', body: { payload: { text: 'Hole is 6 mm', point: { x: 10, y: 1, z: 5 } } } })
		await expect(card).not.toContainText('has been deleted')
	})

	test('by somebody else in the same note meanwhile is not lost: the person chooses', async ({ page }) => {
		const notes = [annotation(1, 'Hole')]
		await openWithNotes(page, server.url, notes)
		await turnOn(page, /^Annotation/)
		const change = (text: string) => { notes[0].payload = { ...notes[0].payload, text } }
		const card = page.locator('.annotation-item')
		change('Hole, 6 mm as agreed')
		await field(page, 1).fill('Hole!')
		await expect(card.locator('.note-theirs')).toHaveText('Hole, 6 mm as agreed')
		await expect(field(page, 1)).toHaveValue('Hole!')
		expect(notes[0].payload.text).toBe('Hole, 6 mm as agreed')

		await card.getByRole('button', { name: 'Use theirs' }).click()
		await expect(field(page, 1)).toHaveValue('Hole, 6 mm as agreed')
		await expect(card.locator('.note-theirs')).toHaveCount(0)
		await expect(page.locator('.annotation-sync-pill')).toHaveText('Saved')

		change('Hole, 7 mm')
		await field(page, 1).fill('Hole, 6 mm, reamed')
		await card.getByRole('button', { name: 'Keep mine' }).click()
		await expect.poll(() => notes[0].payload.text).toBe('Hole, 6 mm, reamed')
		await expect(card).not.toContainText('Somebody else')
	})

	test('of a reply is still there when the panel is opened again', async ({ page }) => {
		await openWithNotes(page, server.url, [annotation(1, 'Hole')])
		await turnOn(page, /^Annotation/)
		const reply = page.locator('.annotation-item').getByLabel('Reply', { exact: true })
		await reply.fill('Drilled, I think')
		await page.getByRole('button', { name: 'Close annotations' }).click()
		await expect(page.locator('.annotation-overlay')).toHaveCount(0)
		await turnOn(page, /^Annotation/)
		await expect(reply).toHaveValue('Drilled, I think')
		await page.locator('.note-reply-send').click()
		await expect(reply).toHaveValue('')
	})
})

test.describe('the bin', () => {
	/** Answers each question the page asks, and keeps what was asked */
	const asked = (page: Page, accept: () => boolean) => {
		const questions: string[] = []
		page.on('dialog', (dialog) => {
			questions.push(dialog.message())
			return accept() ? dialog.accept() : dialog.dismiss()
		})
		return questions
	}

	test("asks before somebody else's note and its thread go for everyone, and not for one's own", async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, [annotation(1, 'Hole', { replies: [reply(9, 'Yes'), reply(10, 'No')] })])
		let accept = false
		const questions = asked(page, () => accept)
		await turnOn(page, /^Annotation/)
		await page.getByRole('button', { name: 'Delete annotation 1' }).click()
		expect(questions).toEqual(['Delete this note by Bob for everyone who can open this model?\n\nIts 2 replies will be deleted too.'])
		await expect(page.locator('.annotation-item')).toHaveCount(1)
		expect(sent).toEqual([])

		await page.locator('[data-reply-id="9"]').getByRole('button', { name: 'Delete' }).click()
		expect(questions[1]).toBe('Delete this reply by Bob for everyone who can open this model?')
		await expect(page.locator('.note-reply')).toHaveCount(2)
		expect(sent).toEqual([])

		accept = true
		await page.getByRole('button', { name: 'Delete annotation 1' }).click()
		await expect(page.locator('.annotation-item')).toHaveCount(0)
		await expect.poll(() => sent.map(({ method }) => method)).toEqual(['DELETE'])

		// One just placed by mistake
		const { x, y } = await middle(page)
		await page.mouse.click(x, y)
		await expect.poll(() => sent.length).toBe(2)
		await expect(page.locator('.annotation-sync-pill')).toHaveText('Saved')
		await page.getByRole('button', { name: 'Delete annotation 1' }).click()
		await expect.poll(() => sent.at(-1)?.method).toBe('DELETE')
		expect(questions).toHaveLength(3)
	})

	test("asks before somebody else's distance goes", async ({ page }) => {
		const { sent } = await openWithNotes(page, server.url, [distance(2)])
		const questions = asked(page, () => false)
		await turnOn(page, /^Measure/)
		await page.getByRole('button', { name: 'Delete measurement 1' }).click()
		expect(questions).toHaveLength(1)
		await expect(page.locator('.measurement-item')).toHaveCount(1)
		expect(sent).toEqual([])
	})
})
