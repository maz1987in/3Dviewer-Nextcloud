/**
 * The annotations JSON file through the whole app: Export writes each note's place on the
 * model, and Import puts a note written that way back on the model as it is now, wherever
 * this opening has centred it or the gizmo has moved it.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

const CUBE = { id: 7501, name: 'cube.stl', body: stlCube(10) }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const viewer = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer'

/** Import a notes file, as the panel's file input hands it over (the input is in a panel) */
async function importFile(page: Page, doc: object) {
	await page.evaluate(`${viewer}.onAnnotationImportFile({ target: { files: [new File([${JSON.stringify(JSON.stringify(doc))}], 'notes.json', { type: 'application/json' })] } })`)
	await expect(page.getByText('Annotations imported')).toBeVisible()
}

test('a note written on the model is imported where it is on the model, and exported there again', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, CUBE)
	// The viewer centres the cube, and the gizmo can move it: move it, so a scene point and
	// a model point are certainly not the same
	await page.evaluate(`(() => { const root = ${viewer}.modelRoot; root.position.x += 7; root.updateMatrixWorld(true) })()`)

	await importFile(page, {
		format: 'threedviewer-annotations',
		version: 3,
		space: 'model',
		annotations: [{ point: { x: 1, y: 2, z: 3 }, text: 'Corner' }],
		measurements: [{ point1: { x: 0, y: 0, z: 0 }, point2: { x: 10, y: 0, z: 0 } }],
		angles: [],
	})

	// Drawn at the model's (1, 2, 3) and (0, 0, 0), wherever that is in the scene now
	const placed = await page.evaluate(`(() => {
		const v = ${viewer}
		const root = v.modelRoot
		root.updateMatrixWorld(true)
		const onModel = (p) => { const q = p.clone(); root.worldToLocal(q); return { x: q.x, y: q.y, z: q.z } }
		return {
			annotation: onModel(v.annotation.annotations.value[0].point),
			start: onModel(v.measurement.measurements.value[0].point1),
			end: onModel(v.measurement.measurements.value[0].point2),
		}
	})()`) as any
	for (const [got, want] of [[placed.annotation, [1, 2, 3]], [placed.start, [0, 0, 0]], [placed.end, [10, 0, 0]]]) {
		expect(got.x).toBeCloseTo(want[0], 6)
		expect(got.y).toBeCloseTo(want[1], 6)
		expect(got.z).toBeCloseTo(want[2], 6)
	}

	// Moved again: the markers stay where they were drawn, the notes stay where they are on
	// the model, and the file says where they are on the model
	await page.evaluate(`(() => { const root = ${viewer}.modelRoot; root.position.z += 30; root.updateMatrixWorld(true) })()`)

	// Exported: on the model, and saying so
	const download = page.waitForEvent('download')
	await page.evaluate(`${viewer}.exportAnnotationsJSON()`)
	const written = JSON.parse(await (await (await download).createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8')))
	expect(written.space).toBe('model')
	expect(written.annotations[0].point.x).toBeCloseTo(1, 6)
	expect(written.annotations[0].point.y).toBeCloseTo(2, 6)
	expect(written.annotations[0].point.z).toBeCloseTo(3, 6)
	expect(written.measurements[0].point2.x).toBeCloseTo(10, 6)
	expect(errors).toEqual([])
})

test('a file from an older version, in scene space, is drawn where it says', async ({ page }) => {
	await openViewer(page, server.url, CUBE)

	await importFile(page, {
		format: 'threedviewer-annotations',
		version: 2,
		annotations: [{ point: { x: 4, y: 5, z: 6 }, text: 'Old' }],
	})

	const point = await page.evaluate(`(() => { const p = ${viewer}.annotation.annotations.value[0].point; return { x: p.x, y: p.y, z: p.z } })()`)
	expect(point).toEqual({ x: 4, y: 5, z: 6 })
})
