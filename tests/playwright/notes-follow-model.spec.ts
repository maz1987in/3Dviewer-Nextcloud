/**
 * Annotations and measurements stay on the model when it is moved. The transform gizmo,
 * Reset, Lay on a face and a scan's "up" move the model root, and the markers, drawn under
 * the scene, used to stay where they were drawn while the model moved away from them.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const NOTES = [
	{ id: 41, type: 'annotation', author: null, payload: { space: 'model', point: { x: 10, y: 0, z: 0 }, text: 'Edge' } },
	{ id: 42, type: 'measurement', author: null, payload: { space: 'model', points: [{ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }] } },
]

const viewer = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer'

test('a note\'s marker and a distance stay on the model when it is moved and turned', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, { id: 7611, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', notes: NOTES })
	await expect.poll(() => page.evaluate(`${viewer}.annotation.annotations.value.length + ${viewer}.measurement.measurements.value.length`)).toBe(2)
	const reading = await page.evaluate(`${viewer}.measurement.measurements.value[0].formatted`)

	// What the transform gizmo does: the root moves and turns
	await page.evaluate(`(() => {
		const root = ${viewer}.modelRoot
		root.position.x += 25
		root.rotation.y = Math.PI / 2
	})()`)

	// Each is where its points are on the model, as it is now
	await expect.poll(() => page.evaluate(`(() => {
		const v = ${viewer}
		const root = v.modelRoot
		root.updateMatrixWorld(true)
		const onModel = (p) => root.localToWorld(root.position.clone().set(p.x, p.y, p.z))
		const note = v.annotation.annotations.value[0]
		const distance = v.measurement.measurements.value[0]
		return Math.max(
			note.point.distanceTo(onModel({ x: 10, y: 0, z: 0 })),
			note.pointMesh.position.distanceTo(onModel({ x: 10, y: 0, z: 0 })),
			distance.point1.distanceTo(onModel({ x: 0, y: 0, z: 0 })),
			distance.point2.distanceTo(onModel({ x: 10, y: 0, z: 0 })),
		)
	})()`)).toBeLessThan(1e-6)
	expect(await page.evaluate(`${viewer}.measurement.measurements.value[0].formatted`)).toBe(reading)
	expect(errors).toEqual([])
})
