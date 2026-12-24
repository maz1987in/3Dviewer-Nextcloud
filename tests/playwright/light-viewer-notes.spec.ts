/**
 * A public link opens in the light viewer, which shows none of the model's shared notes: they
 * are often written for colleagues, and whoever shared the model has not been asked.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test('a public link neither asks for a model\'s notes nor shows them', async ({ page }) => {
	const asked: string[] = []
	page.on('request', (request) => { if (/\/notes(\/|\?|$)/.test(request.url())) asked.push(request.url()) })
	const note = { id: 1, type: 'annotation', author: null, createdAt: 1, updatedAt: 1, state: 'open', resolvedBy: null, resolvedAt: null, mentions: {}, replies: [], payload: { space: 'model', point: { x: 10, y: 10, z: 10 }, text: 'For us only' } }

	await openViewer(page, server.url, { id: 7421, name: 'cube.stl', body: stlCube(10) }, { user: null, publicToken: 'tok7421', lite: true, notes: [note] })

	await expect(page.getByRole('button', { name: 'Model info' })).toBeVisible()
	await expect(page.getByRole('button', { name: /^Notes/ })).toHaveCount(0)
	expect(asked).toEqual([])
})
