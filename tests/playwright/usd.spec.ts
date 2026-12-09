/**
 * A loose USD stage in the full viewer, signed in: tests/fixtures/usd-assembly, written by
 * OpenUSD (scripts/make-usd-fixture.py), a text root in centimetres that references a binary
 * bolt, textured through `../textures/checker.png`, and a text nut 20 cm along x. The viewer
 * finds each file the stage names in the user's folder, as it does an OBJ's, and opens them
 * together. What is named and where it goes is pinned by tests/unit/loaders/usdCompanions.test.js
 * and usdLoader.test.js; the thumbnail by tests/playwright/thumbnail-worker.spec.ts.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer, openViewer } from './helpers/viewerServer'

const ASSEMBLY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/usd-assembly')

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** The companions, by where they are in the user's files, each with an id that no model route matches */
const COMPANIONS: Record<string, number> = {
	'scenes/parts/bolt.usdc': 9101,
	'scenes/parts/nut.usda': 9102,
	'scenes/textures/checker.png': 9103,
}

/**
 * Answer the file lookups for the stage's folder, holding the files given, and record each
 * request made for one.
 * @param page - the page
 * @param present - the companions that are there
 */
async function serveFolder(page: Page, present: string[]) {
	const requested: string[] = []
	const held = Object.fromEntries(Object.entries(COMPANIONS).filter(([where]) => present.includes(where)))
	const clean = (value: string | null) => (value ?? '').replace(/^\/+|\/+$/g, '')
	await page.route('**/apps/threedviewer/api/files/find*', (route) => {
		const where = clean(new URL(route.request().url()).searchParams.get('path'))
		requested.push(where)
		return held[where]
			? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: held[where] }) })
			: route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
	})
	await page.route('**/apps/threedviewer/api/files/list*', (route) => {
		const folder = clean(new URL(route.request().url()).searchParams.get('folder'))
		const files = Object.entries(held)
			.filter(([where]) => where.slice(0, where.lastIndexOf('/')) === folder)
			.map(([where, id]) => ({ id, name: where.split('/').pop() }))
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files, folders: [] }) })
	})
	for (const [where, id] of Object.entries(held)) {
		await page.route(`**/apps/threedviewer/api/file/${id}`, (route) => {
			requested.push(where)
			return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fs.readFileSync(path.join(ASSEMBLY, where.replace(/^scenes\//, ''))) })
		})
	}
	return requested
}

const STAGE = { id: 9100, name: 'assembly.usda', body: fs.readFileSync(path.join(ASSEMBLY, 'assembly.usda')) }

/** Each mesh's size in millimetres (the scene is in metres), and the width of its texture: the 1-pixel placeholder for one not found */
const drawn = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const meshes: Record<string, { size: number[], texture: number | null }> = {}
	viewer.modelRoot.updateMatrixWorld(true)
	viewer.modelRoot.traverse((child: any) => {
		if (!child.isMesh) return
		child.geometry.computeBoundingBox()
		const box = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld)
		const [min, max] = [box.min.toArray(), box.max.toArray()]
		meshes[child.name] = {
			size: max.map((value: number, i: number) => Math.round((value - min[i]) * 1000)),
			texture: child.material?.map?.image?.width ?? null,
		}
	})
	return meshes
})

test('opens with the layers it references, at their size, the bolt with the texture its layer names', async ({ page }) => {
	await serveFolder(page, Object.keys(COMPANIONS))
	const { errors } = await openViewer(page, server.url, STAGE, { user: 'alice', dir: '/scenes' })

	const meshes = await drawn(page)
	// three names a referenced layer's one mesh after the prim that references it
	expect(Object.keys(meshes).sort()).toEqual(['Bolt', 'Nut'])
	// checker.png is 64 pixels wide
	expect(meshes.Bolt).toEqual({ size: [20, 100, 20], texture: 64 })
	expect(meshes.Nut).toEqual({ size: [40, 20, 40], texture: null })
	await expect(page.getByText(/could not be loaded/)).toHaveCount(0)
	expect(errors).toEqual([])
})

test('opens without a texture that is not there, and says which', async ({ page }) => {
	const requested = await serveFolder(page, ['scenes/parts/bolt.usdc', 'scenes/parts/nut.usda'])
	const { errors } = await openViewer(page, server.url, { ...STAGE, id: 9110 }, { user: 'alice', dir: '/scenes' })

	const meshes = await drawn(page)
	expect(meshes.Bolt.size).toEqual([20, 100, 20])
	expect(meshes.Bolt.texture).not.toBe(64)
	expect(meshes.Nut.size).toEqual([40, 20, 40])
	await expect(page.getByText('A texture could not be loaded: ../textures/checker.png')).toBeVisible()
	// Never the sub-layer three does not read
	expect(requested.some((where) => where.includes('unused'))).toBe(false)
	expect(errors).toEqual([])
})

test.describe('on a public link', () => {
	const TOKEN = 'Ed96SnZ8K4PW4dx'
	const CRATE = { id: 9200, name: 'crate.usdc', body: fs.readFileSync(path.join(ASSEMBLY, 'crate.usdc')) }

	/** Answer the share's companion route by name, as the server does for what the stage names; record each request */
	async function serveShare(page: Page, held: Record<string, string>) {
		const requested: string[] = []
		await page.route(`**/apps/threedviewer/public/file/${TOKEN}/*/dep/*`, (route) => {
			const name = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '')
			requested.push(name)
			return held[name]
				? route.fulfill({ status: 200, contentType: 'application/octet-stream', body: fs.readFileSync(path.join(ASSEMBLY, held[name])) })
				: route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Dependency not found"}' })
		})
		await page.route('**/apps/threedviewer/api/**', (route) => {
			requested.push(`signed-in route: ${route.request().url()}`)
			return route.fulfill({ status: 401, body: '' })
		})
		return requested
	}

	test('a stage exported on its own opens with the texture it names', async ({ page }) => {
		const requested = await serveShare(page, { 'checker.png': 'textures/checker.png' })
		const { errors } = await openViewer(page, server.url, CRATE, { user: null, publicToken: TOKEN, openPanel: false })

		const meshes = await drawn(page)
		// A layer opened on its own names its one mesh after the mesh's own prim
		expect(meshes.Box).toEqual({ size: [40, 40, 40], texture: 64 })
		expect(requested).toEqual(['checker.png'])
		expect(errors).toEqual([])
	})

	test('asks for none of the layers a stage references, which are not shared, and says it has nothing to draw without them', async ({ page }) => {
		const requested = await serveShare(page, {})
		await openViewer(page, server.url, { ...STAGE, id: 9210 }, { user: null, publicToken: TOKEN, openPanel: false, loads: false })

		// All the assembly draws is in its layers
		await expect(page.getByText(/No geometry was found in this USD file/).first()).toBeVisible({ timeout: 30000 })
		expect(requested).toEqual([])
	})
})
