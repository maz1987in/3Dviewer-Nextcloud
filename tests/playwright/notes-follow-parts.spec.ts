/**
 * Annotations and measurements stay on the part they are on in Exploded view. It moves the
 * parts inside the model, and the markers, which follow the model, stayed where the parts
 * had been.
 */
import { test, expect } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

// Two cubes side by side, as two objects: two meshes, which Exploded view can take apart
const TWO_CUBES_OBJ = [
	'o left',
	'v 0 0 0', 'v 10 0 0', 'v 10 10 0', 'v 0 10 0',
	'v 0 0 10', 'v 10 0 10', 'v 10 10 10', 'v 0 10 10',
	'f 1 4 3 2', 'f 5 6 7 8', 'f 1 2 6 5', 'f 2 3 7 6', 'f 3 4 8 7', 'f 4 1 5 8',
	'o right',
	'v 12 0 0', 'v 22 0 0', 'v 22 10 0', 'v 12 10 0',
	'v 12 0 10', 'v 22 0 10', 'v 22 10 10', 'v 12 10 10',
	'f 9 12 11 10', 'f 13 14 15 16', 'f 9 10 14 13', 'f 10 11 15 14', 'f 11 12 16 15', 'f 12 9 13 16',
].join('\n')

// On the right cube's far face, and from the left cube's near face to it
const ON_RIGHT = { x: 22, y: 5, z: 5 }
const ON_LEFT = { x: 0, y: 5, z: 5 }
const NOTES = [
	{ id: 51, type: 'annotation', author: null, payload: { space: 'model', point: ON_RIGHT, text: 'Right' } },
	{ id: 52, type: 'measurement', author: null, payload: { space: 'model', points: [ON_LEFT, ON_RIGHT] } },
]

const app = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'
const viewer = `${app}.$refs.viewer`

test('a note on a part, and a distance from one part to another, follow the parts apart', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, { id: 7621, name: 'parts.obj', body: TWO_CUBES_OBJ }, { user: 'alice', notes: NOTES })
	await expect.poll(() => page.evaluate(`${viewer}.annotation.annotations.value.length + ${viewer}.measurement.measurements.value.length`)).toBe(2)
	const together = await page.evaluate(`${viewer}.measurement.measurements.value[0].distance`)

	await page.evaluate(`(() => { ${app}.onToggleExplodedView(); ${app}.onSetExplodedFactor(1) })()`)

	// Each point is where it is on its part, as the part now is
	await expect.poll(() => page.evaluate(`(() => {
		const v = ${viewer}
		const meshes = []
		v.modelRoot.traverse((o) => { if (o.isMesh) meshes.push(o) })
		const part = (name) => meshes.find((m) => m.name === name || m.parent?.name === name)
		v.modelRoot.updateMatrixWorld(true)
		const on = (mesh, p) => mesh.localToWorld(mesh.position.clone().set(p.x, p.y, p.z))
		const right = on(part('right'), ${JSON.stringify(ON_RIGHT)})
		const left = on(part('left'), ${JSON.stringify(ON_LEFT)})
		const note = v.annotation.annotations.value[0]
		const distance = v.measurement.measurements.value[0]
		return Math.max(
			note.point.distanceTo(right),
			note.pointMesh.position.distanceTo(right),
			distance.point1.distanceTo(left),
			distance.point2.distanceTo(right),
		)
	})()`)).toBeLessThan(1e-6)
	// The parts are apart, so the distance between them is longer
	expect(await page.evaluate(`${viewer}.measurement.measurements.value[0].distance`)).toBeGreaterThan(together)
	expect(errors).toEqual([])
})

test('a note opened while the parts are apart is drawn on its part, and comes back with it', async ({ page }) => {
	await openViewer(page, server.url, { id: 7622, name: 'first.obj', body: TWO_CUBES_OBJ }, { user: 'alice', notes: NOTES })
	await expect.poll(() => page.evaluate(`${viewer}.annotation.annotations.value.length`)).toBe(1)
	await page.evaluate(`(() => { ${app}.onToggleExplodedView(); ${app}.onSetExplodedFactor(1) })()`)

	// Exploded view stays on for the next model, and its notes are drawn with the parts apart
	await page.route('**/apps/threedviewer/api/file/7623*', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: TWO_CUBES_OBJ }))
	await page.evaluate(`${app}.onSelectFile({ id: 7623, name: 'second.obj' })`)
	const offPart = () => page.evaluate(`(() => {
		const v = ${viewer}
		const note = v.annotation.annotations.value[0]
		if (!note || !v.modelRoot) return null
		const meshes = []
		v.modelRoot.traverse((o) => { if (o.isMesh) meshes.push(o) })
		const right = meshes.find((m) => m.name === 'right' || m.parent?.name === 'right')
		v.modelRoot.updateMatrixWorld(true)
		const p = ${JSON.stringify(ON_RIGHT)}
		return note.point.distanceTo(right.localToWorld(right.position.clone().set(p.x, p.y, p.z)))
	})()`)
	await expect.poll(offPart, { timeout: 15000 }).toBeLessThan(1e-6)

	// Put together again, it is back where it is on the model
	await page.evaluate(`${app}.onToggleExplodedView()`)
	await expect.poll(offPart).toBeLessThan(1e-6)
})

