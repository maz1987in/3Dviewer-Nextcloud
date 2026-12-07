/**
 * A USDZ in the full viewer, as a phone or Blender saves one: tests/fixtures/box-cm.usdz,
 * a binary USD stage written by OpenUSD (scripts/make-usdz-fixture.py), in centimetres and
 * Z-up, with a checker-textured Base and a red Lid that rises over one second. The loader
 * itself is pinned by tests/unit/loaders/usdzLoader.test.js; the thumbnail and the 3D tab's
 * numbers by tests/playwright/thumbnail-worker.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer, openViewer } from './helpers/viewerServer'

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures')

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const BOX = { id: 8301, name: 'box-cm.usdz', body: fs.readFileSync(path.join(FIXTURES, 'box-cm.usdz')) }

const panel = (page: Page) => page.locator('.slide-out-panel')
const tree = (page: Page) => panel(page).getByRole('tree', { name: 'Parts' })

test('opens with its prims as parts and its animation ready to play', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, BOX)

	await panel(page).getByRole('button', { name: 'Parts', exact: true }).click()
	await expect(tree(page)).toBeVisible()
	for (const name of ['Base', 'Lid']) {
		await expect(tree(page).getByRole('treeitem', { name: new RegExp(`^${name}\\b`) })).toBeVisible()
	}
	await expect(panel(page).getByRole('slider', { name: 'Animation' })).toBeVisible()
	expect(errors).toEqual([])
})

test('is drawn upright at its size in metres, with its texture, and its lid rises as it plays', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, { ...BOX, id: 8302 })

	/** Each mesh's size and lowest point, in millimetres (the scene is in metres), and whether it has a texture */
	const drawn = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const meshes: Record<string, { size: number[], bottom: number, textured: boolean }> = {}
		viewer.modelRoot.updateMatrixWorld(true)
		viewer.modelRoot.traverse((child: any) => {
			if (!child.isMesh) return
			child.geometry.computeBoundingBox()
			const box = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld)
			const [min, max] = [box.min.toArray(), box.max.toArray()]
			meshes[child.name] = {
				size: max.map((value: number, i: number) => Math.round((value - min[i]) * 1000)),
				bottom: min[1] * 1000,
				textured: !!child.material?.map?.image,
			}
		})
		return meshes
	})

	const first = await drawn()
	expect(Object.keys(first)).toEqual(['Base', 'Lid'])
	// 10 × 10 × 4 cm, written in centimetres with Z up
	expect(first.Base).toMatchObject({ size: [100, 40, 100], textured: true })
	expect(first.Lid).toMatchObject({ size: [100, 10, 100], textured: false })
	// The lid sits on the base, and rises up to 2 cm over the second the animation lasts
	await expect.poll(async () => {
		const now = await drawn()
		return now.Lid.bottom - now.Base.bottom
	}).toBeGreaterThan(40.5)
	const rise = (await drawn()).Lid.bottom - first.Base.bottom
	expect(rise).toBeLessThanOrEqual(60.001)
	expect(errors).toEqual([])
})
