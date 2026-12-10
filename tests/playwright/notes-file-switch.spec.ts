/**
 * Opening another file takes the last file's notes away at once. They used to stay until
 * the next file's notes had loaded: meanwhile the distances read in the wrong unit, and if
 * the next file could not be opened they stayed, floating with no model and listed as if
 * they were its own.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const NOTES = [
	{ id: 31, type: 'annotation', author: null, payload: { space: 'model', point: { x: 0, y: 0, z: 0 }, text: 'Corner' } },
	{ id: 32, type: 'measurement', author: null, payload: { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }] } },
]

const viewer = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer'

test('the last file\'s notes go when another is opened, though it cannot be', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, { id: 7601, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', notes: NOTES })
	await expect.poll(() => page.evaluate(`${viewer}.annotation.annotations.value.length + ${viewer}.measurement.measurements.value.length`)).toBe(2)

	await page.route('**/apps/threedviewer/api/file/7602*', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not here"}' }))
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 7602, name: 'gone.stl' }))
	await expect(page.locator('.error-display')).toBeVisible({ timeout: 20000 })

	const left = await page.evaluate(`(() => {
		const v = ${viewer}
		const markers = ['annotationGroup', 'measurementGroup']
			.map((name) => v.scene?.getObjectByName?.(name)?.children.length ?? 0)
		return { listed: v.annotation.annotations.value.length + v.measurement.measurements.value.length, markers }
	})()`)
	expect(left).toEqual({ listed: 0, markers: [0, 0] })
	expect(errors).toEqual([])
})
