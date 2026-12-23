/**
 * A stand-in for the signed-in notes routes that behaves as the server does: it keeps the
 * notes it is given, so a note added, changed or deleted is so when it is asked for again.
 * Every request that is not a read is recorded.
 */
import type { Page, Route } from '@playwright/test'
import { openViewer, stlCube, type ViewerModel } from './viewerServer'

export const CUBE: ViewerModel = { id: 7411, name: 'cube.stl', body: stlCube(10) }

type Point = { x: number, y: number, z: number }
type Person = { uid: string, displayName: string }
export type Note = {
	id: number, type: string, payload: { space: string, point?: Point, points?: Point[], text?: string }, author: Person | null,
	createdAt: number, updatedAt: number, state: string, resolvedBy: Person | null, resolvedAt: number | null,
	mentions: Record<string, string>, replies: object[],
}

const BOB = { uid: 'bob', displayName: 'Bob' }
const ALICE = { uid: 'alice', displayName: 'Alice' }
const base = (id: number) => ({ id, author: BOB as Person | null, createdAt: 1, updatedAt: 1, state: 'open', resolvedBy: null, resolvedAt: null, mentions: {}, replies: [] })

export const annotation = (id: number, text: string, extra: Partial<Note> = {}, point: Point = { x: 10, y: id % 10, z: 5 }): Note =>
	({ ...base(id), type: 'annotation', payload: { space: 'model', point, text }, ...extra })
export const distance = (id: number, extra: Partial<Note> = {}): Note =>
	({ ...base(id), type: 'measurement', payload: { space: 'model', points: [{ x: 10, y: 0, z: 0 }, { x: 10, y: 10, z: 10 }] }, ...extra })
export const reply = (id: number, text: string, author: Person | null = BOB) =>
	({ id, text, author, createdAt: 1_800_000_000, updatedAt: 1_800_000_000, mentions: {} })

export type Sent = { method: string, path: string, body: any }
type Options = {
	model?: ViewerModel, query?: string, canEdit?: boolean, settings?: object,
	// Answers a request itself, or leaves it to the server
	answer?: (sent: Sent) => { status: number, body?: object } | undefined,
}

/**
 * Open a model with notes behind it.
 *
 * @param page - the page
 * @param url - the server's URL
 * @param notes - the notes the server holds; changed in place as the viewer changes them
 * @param options - what is opened, by whom, and what the server answers
 */
export async function openWithNotes(page: Page, url: string, notes: Note[], options: Options = {}) {
	const sent: Sent[] = []
	let next = 500
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: options.settings ?? {} }) }))
	// The helper answers the notes route itself and registers first: this one is added after it
	const { errors } = await openViewer(page, url, options.model ?? CUBE, { user: 'alice', query: options.query, openPanel: false })
	await page.route(/\/api\/notes\//, (route: Route) => {
		const request = route.request()
		const { pathname } = new URL(request.url())
		const parts = pathname.split('/notes/')[1].split('/')
		const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
		const method = request.method()
		if (method === 'GET') return json({ canEdit: options.canEdit ?? true, notes, private: [] })

		const call = { method, path: parts.slice(1).join('/'), body: request.postData() ? request.postDataJSON() : null }
		sent.push(call)
		const answer = options.answer?.(call)
		if (answer) return json(answer.body ?? {}, answer.status)

		if (method === 'POST' && parts.length === 1) {
			const created: Note = { ...base(next++), type: call.body.type, payload: call.body.payload, author: ALICE }
			notes.push(created)
			return json(created, 201)
		}
		const target = notes.find((note) => String(note.id) === parts[1])
		if (!target) return json({ error: 'Not found' }, 404)
		if (parts[2] === 'replies') {
			if (method === 'POST') {
				const added = reply(next++, call.body.text, ALICE)
				target.replies.push(added)
				return json(added, 201)
			}
			target.replies = target.replies.filter((one: any) => String(one.id) !== parts[3])
			return route.fulfill({ status: 204 })
		}
		if (parts[2] === 'state') {
			target.state = call.body.state
			return json(target)
		}
		if (method === 'DELETE') {
			notes.splice(notes.indexOf(target), 1)
			return route.fulfill({ status: 204 })
		}
		const current = target.payload.text
		if (call.body.baseText !== undefined && ![call.body.baseText, call.body.payload.text].includes(current)) {
			return json({ error: 'Somebody else has changed this note', code: 'note_changed', note: target }, 409)
		}
		target.payload = call.body.payload
		return json(target)
	})
	await page.evaluate(() => { (window as any).__LOAD_COMPLETE = false })
	await page.reload()
	await page.waitForFunction(() => (window as any).__LOAD_COMPLETE === true, null, { timeout: 60000 })
	return { sent, errors }
}

/** Turn a tool on from the tools panel, and put the panel away: it covers part of the model */
export async function turnOn(page: Page, name: RegExp) {
	await page.click('[aria-label="Toggle tools panel"]')
	await page.locator('.slide-out-panel').getByRole('button', { name }).first().click()
	await page.click('[aria-label="Toggle tools panel"]')
}

/** The middle of the canvas, in page pixels */
export async function middle(page: Page) {
	const box = await page.evaluate(() => {
		const { left, top, width, height } = [...document.querySelectorAll('canvas')]
			.map((canvas) => canvas.getBoundingClientRect())
			.sort((a, b) => b.width * b.height - a.width * a.height)[0]
		return { left, top, width, height }
	})
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}
