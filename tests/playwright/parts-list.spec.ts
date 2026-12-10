/**
 * The Parts panel in the full viewer: a glTF assembly whose parts are three flat colours
 * is opened, and parts are hidden, isolated and chosen the way a user does it, from the
 * list, from the keyboard and by clicking the model. What was drawn is read back from the
 * canvas (the renderer keeps its drawing buffer), so a part that is hidden is shown to be
 * gone from the picture and not only from a list. The pure logic is pinned by the Jest
 * tests in tests/unit/utils/partsTree.test.js and tests/unit/composables/usePartsTree.test.js.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { startServer, openViewer } from './helpers/viewerServer'
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures')

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

// A unit cube, as 12 triangles
const CUBE = [
	[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 0], [1, 1, 1], [1, 0, 1],
	[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 0, 0], [0, 1, 1], [0, 1, 0],
	[0, 1, 0], [0, 1, 1], [1, 1, 1], [0, 1, 0], [1, 1, 1], [1, 1, 0],
	[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 0], [1, 0, 1], [0, 0, 1],
	[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 0, 1], [1, 1, 1], [0, 1, 1],
	[0, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 0], [1, 1, 0], [1, 0, 0],
].map(([x, y, z]) => [x - 0.5, y - 0.5, z - 0.5])

/**
 * Assembly > [ Housing > [Lid, Base], Bolt, Shaft > Gear, an unnamed mesh ], each part one
 * flat colour that no light changes: Housing red, Bolt green, Gear blue, the unnamed one yellow.
 * Shaft holds only Gear, so the two are one row.
 */
function assemblyGltf() {
	const positions = new Float32Array(CUBE.flat())
	const buffer = Buffer.from(positions.buffer)
	const unlit = (r: number, g: number, b: number) => ({ pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1] }, extensions: { KHR_materials_unlit: {} } })
	return JSON.stringify({
		asset: { version: '2.0' },
		extensionsUsed: ['KHR_materials_unlit'],
		buffers: [{ uri: `data:application/octet-stream;base64,${buffer.toString('base64')}`, byteLength: buffer.length }],
		bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: buffer.length, target: 34962 }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }],
		materials: [unlit(1, 0, 0), unlit(0, 1, 0), unlit(0, 0, 1), unlit(1, 1, 0)].map((material) => ({ ...material, doubleSided: true })),
		meshes: [0, 1, 2, 3].map((material) => ({ primitives: [{ attributes: { POSITION: 0 }, material }] })),
		nodes: [
			{ name: 'Assembly', children: [1, 2, 3, 4, 6] },
			{ name: 'Housing', children: [7, 8] },
			{ name: 'Bolt', mesh: 1, translation: [0, 0, 0], extras: { partNumber: 'B-12', supplier: { name: 'Acme' }, note: 'Doors & <Windows>' } },
			{ name: 'Shaft', children: [5] },
			{ mesh: 3, translation: [0, -3, 0] },
			{ name: 'Gear', mesh: 2, translation: [3, 0, 0] },
			{ name: 'Spacer', mesh: 3, translation: [-3, -3, 0] },
			{ name: 'Lid', mesh: 0, translation: [-3, 0.8, 0], scale: [1.5, 0.6, 1] },
			{ name: 'Base', mesh: 0, translation: [-3, -0.8, 0], scale: [1.5, 0.6, 1] },
		],
		scenes: [{ nodes: [0] }],
		scene: 0,
	})
}

const ASSEMBLY = { id: 8101, name: 'assembly.gltf', body: assemblyGltf() }

/**
 * Grid > 450 red cubes, and Other > one green cube: a part with more meshes than the tint
 * draws one by one
 */
function gridGltf() {
	const positions = new Float32Array(CUBE.flat())
	const buffer = Buffer.from(positions.buffer)
	const unlit = (r: number, g: number, b: number) => ({ pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1] }, extensions: { KHR_materials_unlit: {} }, doubleSided: true })
	const cubes = Array.from({ length: 450 }, (_, i) => ({ name: `Cube ${i + 1}`, mesh: 0, translation: [(i % 30) * 1.5, Math.floor(i / 30) * 1.5, 0] }))
	return JSON.stringify({
		asset: { version: '2.0' },
		extensionsUsed: ['KHR_materials_unlit'],
		buffers: [{ uri: `data:application/octet-stream;base64,${buffer.toString('base64')}`, byteLength: buffer.length }],
		bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: buffer.length, target: 34962 }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] }],
		materials: [unlit(1, 0, 0), unlit(0, 1, 0)],
		meshes: [0, 1].map((material) => ({ primitives: [{ attributes: { POSITION: 0 }, material }] })),
		nodes: [
			{ name: 'Model', children: [1, 2] },
			{ name: 'Grid', children: cubes.map((_, i) => i + 4) },
			{ name: 'Other', children: [3] },
			{ name: 'Green cube', mesh: 1, translation: [22, -3, 0] },
			...cubes,
		],
		scenes: [{ nodes: [0] }],
		scene: 0,
	})
}

/** Three thousand one-triangle objects: a model whose list could not be built row by row */
const MANY = {
	id: 8102,
	name: 'many.obj',
	body: Array.from({ length: 3000 }, (_, i) => `o Part ${i + 1}\nv ${i % 60} ${Math.floor(i / 60)} 0\nv ${(i % 60) + 0.8} ${Math.floor(i / 60)} 0\nv ${i % 60} ${Math.floor(i / 60) + 0.8} 0\nf ${i * 3 + 1} ${i * 3 + 2} ${i * 3 + 3}`).join('\n'),
}

const panel = (page: Page) => page.locator('.slide-out-panel')
const tree = (page: Page) => panel(page).getByRole('tree', { name: 'Parts' })
const row = (page: Page, name: string | RegExp) => tree(page).getByRole('treeitem', { name })
const action = (page: Page, name: string) => panel(page).getByRole('group', { name: 'Selected part' }).getByRole('button', { name, exact: true })

/** Open the Parts section, which starts closed, and switch off the grid and axes, whose lines are red, green and blue. */
async function openParts(page: Page) {
	await panel(page).getByRole('button', { name: 'Parts', exact: true }).click()
	await expect(tree(page)).toBeVisible()
	for (const name of ['Grid', 'Axes']) {
		const toggle = panel(page).getByRole('switch', { name })
		if (await toggle.getAttribute('aria-checked') === 'true') await toggle.click()
	}
}

/** What the viewer's canvas shows, as the number of pixels of each flat colour */
const colours = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const canvas = viewer.renderer.domElement as HTMLCanvasElement
	const copy = document.createElement('canvas')
	copy.width = canvas.width
	copy.height = canvas.height
	const ctx = copy.getContext('2d')!
	ctx.drawImage(canvas, 0, 0)
	const { data } = ctx.getImageData(0, 0, copy.width, copy.height)
	const count = { red: 0, green: 0, blue: 0, yellow: 0 }
	for (let i = 0; i < data.length; i += 4) {
		const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
		if (r > 100 && g < r * 0.4 && b < r * 0.4) count.red++
		else if (g > 100 && r < g * 0.4 && b < g * 0.4) count.green++
		else if (b > 100 && r < b * 0.4 && g < b * 0.4) count.blue++
		else if (r > 100 && g > 100 && b < r * 0.4 && Math.abs(r - g) < 0.25 * r) count.yellow++
	}
	return count
})

/** The model's nodes and the scene's tint, as the viewer holds them */
const sceneState = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const root = viewer.modelRoot
	const visible = (name: string) => root.getObjectByName(name)?.visible
	return {
		housing: visible('Housing'),
		bolt: visible('Bolt'),
		shaft: visible('Shaft'),
		gear: visible('Gear'),
		tint: viewer.scene.children.filter((child: any) => child.name === 'parts-highlight').reduce((n: number, group: any) => n + group.children.length, 0),
		target: viewer.camera.controls.value.target.toArray() as number[],
	}
})

/** A point of bare canvas, away from the model and from what is drawn over the canvas */
const bareCanvas = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const canvas = viewer.renderer.domElement as HTMLCanvasElement
	const rect = canvas.getBoundingClientRect()
	for (const [fx, fy] of [[0.1, 0.25], [0.3, 0.12], [0.1, 0.5], [0.3, 0.8], [0.5, 0.92]]) {
		const x = rect.left + rect.width * fx
		const y = rect.top + rect.height * fy
		if (document.elementFromPoint(x, y) === canvas) return { x, y }
	}
	throw new Error('no bare canvas to click')
})

/** Click where nothing is drawn: it chooses no part */
async function clickNothing(page: Page) {
	const { x, y } = await bareCanvas(page)
	await page.mouse.click(x, y)
}

/** Where on the page a named part is drawn, if it is on bare canvas */
const screenOf = (page: Page, name: string) => page.evaluate((partName) => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const node = viewer.modelRoot.getObjectByName(partName)
	const centre = new (viewer.modelRoot.position.constructor)()
	node.updateWorldMatrix(true, true)
	centre.setFromMatrixPosition(node.matrixWorld).project(viewer.camera.camera.value)
	const rect = viewer.renderer.domElement.getBoundingClientRect()
	const x = rect.left + ((centre.x + 1) / 2) * rect.width
	const y = rect.top + ((1 - centre.y) / 2) * rect.height
	return { x, y, onCanvas: document.elementFromPoint(x, y) === viewer.renderer.domElement }
}, name)

test.describe('the Parts panel', () => {
	test('lists the parts, collapsed, with a name for each part and a way to open the group', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		// The wrapper with one thing in it is not a row: the list starts at the first choice,
		// a single-child chain is one row, and a part with no name has one made for it
		await expect(tree(page).getByRole('treeitem')).toHaveCount(5)
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-expanded', 'false')
		await expect(row(page, /^Housing/)).toHaveAccessibleName('Housing, 2 parts')
		await expect(row(page, /^Bolt/)).not.toHaveAttribute('aria-expanded', /.*/)
		await expect(row(page, /^Shaft › Gear/)).toBeVisible()
		await expect(row(page, /^Mesh 4/)).toBeVisible()
		await expect(row(page, /^Spacer/)).toBeVisible()
		await expect(panel(page).getByRole('status').filter({ hasText: '6 parts' })).toBeVisible()

		// Opening a group makes its rows, one level in
		await row(page, /^Housing/).locator('.parts-twisty').click()
		await expect(tree(page).getByRole('treeitem')).toHaveCount(7)
		await expect(row(page, /^Lid/)).toHaveAttribute('aria-level', '2')
		await expect(row(page, /^Lid/)).toHaveAttribute('aria-posinset', '1')
		await expect(row(page, /^Lid/)).toHaveAttribute('aria-setsize', '2')
		expect(errors).toEqual([])
	})

	test('hides a part from the picture and shows it again, through render modes and Exploded view', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect.poll(() => colours(page)).toMatchObject({ red: expect.any(Number) })
		const whole = await colours(page)
		expect(whole.red).toBeGreaterThan(200)
		expect(whole.green).toBeGreaterThan(200)
		expect(whole.blue).toBeGreaterThan(200)

		// Choose the bolt and hide it: no green is drawn, the rest is untouched
		await row(page, /^Bolt/).click()
		await action(page, 'Hide').click()
		await expect(row(page, /^Bolt/)).toHaveAccessibleName('Bolt, hidden')
		await expect(action(page, 'Show')).toBeVisible()
		await expect.poll(async () => (await colours(page)).green).toBeLessThan(20)
		const hidden = await colours(page)
		expect(hidden.red).toBeGreaterThan(whole.red * 0.8)
		expect(hidden.blue).toBeGreaterThan(whole.blue * 0.8)

		// It stays hidden through every render mode and through Exploded view
		for (const mode of ['Clay', 'Normals', 'X-ray', 'Standard']) {
			await panel(page).getByRole('button', { name: mode, exact: true }).click()
			expect((await sceneState(page)).bolt).toBe(false)
		}
		await panel(page).getByRole('button', { name: 'Exploded View' }).click()
		await expect(panel(page).getByRole('slider', { name: 'Explosion' })).toBeVisible()
		await panel(page).getByRole('slider', { name: 'Explosion' }).fill('1')
		expect((await sceneState(page)).bolt).toBe(false)
		await expect.poll(async () => (await colours(page)).green).toBeLessThan(20)
		await panel(page).getByRole('button', { name: 'Exploded View' }).click()

		await action(page, 'Show').click()
		await expect(row(page, /^Bolt/)).toHaveAccessibleName('Bolt')
		// The chosen part is tinted over its own colour: choose nothing to read the colour
		await clickNothing(page)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(whole.green * 0.8)
		expect(errors).toEqual([])
	})

	test('isolates a part, and Show all brings everything back', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)

		await row(page, /^Housing/).click()
		await action(page, 'Isolate').click()
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'true')
		await expect(row(page, /^Housing/)).toHaveAccessibleName('Housing, 2 parts, isolated')
		await clickNothing(page)
		await expect.poll(async () => (await colours(page)).green).toBeLessThan(20)
		const isolated = await colours(page)
		expect(isolated.green).toBeLessThan(20)
		expect(isolated.blue).toBeLessThan(20)
		expect(isolated.yellow).toBeLessThan(20)
		expect(isolated.red).toBeGreaterThan(200)

		// A second press shows what was showing; hide two, then Show all
		await row(page, /^Housing/).click()
		await action(page, 'Isolate').click()
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'false')
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)

		await row(page, /^Bolt/).click()
		await action(page, 'Hide').click()
		await row(page, /^Shaft/).click()
		await action(page, 'Hide').click()
		await expect(panel(page).getByRole('status').filter({ hasText: '2 hidden' })).toBeVisible()
		await clickNothing(page)
		await expect.poll(async () => (await colours(page)).blue).toBeLessThan(20)

		await action(page, 'Show all').click()
		const state = await sceneState(page)
		expect([state.bolt, state.shaft, state.gear, state.housing]).toEqual([true, true, true, true])
		await expect.poll(async () => (await colours(page)).blue).toBeGreaterThan(200)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)
		await expect(action(page, 'Show all')).toBeDisabled()
		expect(errors).toEqual([])
	})

	test('a part chosen in the list is tinted in the model, and one clicked in the model is chosen in the list', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)
		const wholeRed = (await colours(page)).red

		// List to model: choosing a group tints every mesh of it, over its own colour
		await row(page, /^Housing/).click()
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-selected', 'true')
		expect((await sceneState(page)).tint).toBe(2)
		// ...so the red the housing is drawn in is covered by the accent colour
		await expect.poll(async () => (await colours(page)).red).toBeLessThan(wholeRed * 0.5)
		await expect(panel(page).locator('.parts-detail-name')).toHaveText('Housing')
		await expect(panel(page).locator('.parts-facts')).toContainText('2 parts')

		// Model to list: a click on the bolt chooses it, and a click on nothing chooses none
		const bolt = await screenOf(page, 'Bolt')
		expect(bolt.onCanvas).toBe(true)
		await page.mouse.click(bolt.x, bolt.y)
		await expect(row(page, /^Bolt/)).toHaveAttribute('aria-selected', 'true')
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-selected', 'false')
		expect((await sceneState(page)).tint).toBe(1)

		// A click on a part inside a group opens the group in the list
		const lid = await screenOf(page, 'Lid')
		expect(lid.onCanvas).toBe(true)
		await page.mouse.click(lid.x, lid.y)
		await expect(row(page, /^Lid/)).toHaveAttribute('aria-selected', 'true')
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-expanded', 'true')

		// Orbiting the model is not a choice: a drag that ends over the bolt leaves it as it was
		await page.mouse.move(bolt.x - 40, bolt.y + 5)
		await page.mouse.down()
		await page.mouse.move(bolt.x, bolt.y, { steps: 5 })
		await page.mouse.up()
		await expect(row(page, /^Lid/)).toHaveAttribute('aria-selected', 'true')
		// The drag turned the model, so where the bolt is drawn has changed
		const turned = await screenOf(page, 'Bolt')

		await clickNothing(page)
		await expect(tree(page).locator('[aria-selected="true"]')).toHaveCount(0)
		expect((await sceneState(page)).tint).toBe(0)

		// A hidden part cannot be clicked
		await row(page, /^Bolt/).click()
		await action(page, 'Hide').click()
		await expect(row(page, /^Bolt/)).toHaveAttribute('aria-selected', 'true')
		await page.mouse.click(turned.x, turned.y)
		// Nothing is drawn there now, so nothing is chosen
		await expect(tree(page).locator('[aria-selected="true"]')).toHaveCount(0)
		expect(errors).toEqual([])
	})

	test('shows what the file says about a chosen part, and nothing for a part it says nothing about', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		await row(page, /^Bolt/).click()
		const detail = panel(page).locator('.parts-detail')
		await expect(detail.locator('.parts-detail-name')).toHaveText('Bolt')
		const custom = detail.locator('details', { hasText: 'Custom properties' })
		await expect(custom).toHaveAttribute('open', '')
		await expect(custom).toContainText('partNumber')
		await expect(custom).toContainText('B-12')
		const supplier = detail.locator('details', { hasText: 'supplier' })
		await supplier.locator('summary').click()
		await expect(supplier).toContainText('Acme')

		await row(page, /^Housing/).click()
		await expect(detail.locator('.parts-detail-name')).toHaveText('Housing')
		await expect(detail.locator('details')).toHaveCount(0)
		await expect(detail.locator('.parts-note')).toHaveCount(0)
		expect(errors).toEqual([])
	})

	test('zooms to a part without moving where Reset View goes back to', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		const before = await sceneState(page)
		// The viewer sets the model down on its grid, so the gear is not where the file put it
		const gear = await page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			return viewer.modelRoot.getObjectByName('Gear').getWorldPosition(viewer.modelRoot.position.clone()).toArray() as number[]
		})
		expect(Math.abs(gear[0] - before.target[0])).toBeGreaterThan(2)

		await row(page, /^Shaft › Gear/).click()
		await action(page, 'Zoom to').click()
		await expect.poll(async () => {
			const { target } = await sceneState(page)
			return Math.abs(target[0] - gear[0]) + Math.abs(target[1] - gear[1]) + Math.abs(target[2] - gear[2])
		}).toBeLessThan(0.3)
		await panel(page).getByRole('button', { name: /^Reset View/ }).click()
		await expect.poll(async () => {
			const { target } = await sceneState(page)
			return Math.abs(target[0] - before.target[0]) + Math.abs(target[1] - before.target[1])
		}).toBeLessThan(0.3)
		expect(errors).toEqual([])
	})

	test('the filter lists matches by name from anywhere in the tree, and Escape clears it', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		const filter = panel(page).getByRole('searchbox', { name: 'Filter parts by name' })
		await filter.fill('ba')
		await expect(tree(page).getByRole('treeitem')).toHaveCount(1)
		await expect(row(page, /^Base/)).toHaveAccessibleName('Base, Housing')
		await expect(panel(page).getByRole('status').filter({ hasText: '1 match' })).toBeVisible()

		await filter.fill('zzz')
		await expect(panel(page).getByText('No part has that name or property.')).toBeVisible()

		await filter.press('Escape')
		await expect(filter).toHaveValue('')
		await expect(panel(page)).toBeVisible()
		await expect(tree(page).getByRole('treeitem')).toHaveCount(5)
		expect(errors).toEqual([])
	})

	test('the filter finds a part by what its file says about it, and shows what it was found by', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		const filter = panel(page).getByRole('searchbox', { name: 'Filter parts by name or property' })

		await filter.fill('b-12')
		await expect(tree(page).getByRole('treeitem')).toHaveCount(1)
		await expect(row(page, /^Bolt/)).toHaveAccessibleName('Bolt, partNumber: B-12')
		await expect(row(page, /^Bolt/).locator('.parts-secondary')).toHaveText('partNumber: B-12')

		// A property in a group of its own
		await filter.fill('ACME')
		await expect(row(page, /^Bolt/).locator('.parts-secondary')).toHaveText('name: Acme')

		// Shown as written, not as HTML
		await filter.fill('doors &')
		await expect(row(page, /^Bolt/).locator('.parts-secondary')).toHaveText('note: Doors & <Windows>')
		await expect(row(page, /^Bolt/)).toHaveAccessibleName('Bolt, note: Doors & <Windows>')

		await row(page, /^Bolt/).click()
		await expect(panel(page).locator('.parts-detail details', { hasText: 'Custom properties' })).toContainText('B-12')
		expect(errors).toEqual([])
	})
})

test.describe('a large part', () => {
	const GRID = { id: 8106, name: 'grid.gltf', body: gridGltf() }

	test('is tinted whole, in one batch, and the tint hides with it', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, GRID)
		await openParts(page)
		await expect.poll(async () => (await colours(page)).red).toBeGreaterThan(2000)
		const wholeRed = (await colours(page)).red
		const batch = () => page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			const tint = viewer.scene.children.find((child: any) => child.name === 'parts-highlight')
			const batched = tint?.children.find((child: any) => child.isBatchedMesh)
			return batched ? { instances: batched.instanceCount, drawn: tint.children.length } : null
		})

		await row(page, /^Grid/).click()
		await expect(row(page, /^Grid/)).toHaveAttribute('aria-selected', 'true')
		// Every cube is under the accent colour: drawn one by one, 50 would be left red
		await expect.poll(async () => (await colours(page)).red).toBeLessThan(wholeRed * 0.02)
		expect(await batch()).toEqual({ instances: 450, drawn: 1 })

		await action(page, 'Hide').click()
		await expect.poll(async () => (await colours(page)).red).toBe(0)
		// The tint went with the cubes, though it is in no colour the count knows
		expect(await page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			const tint = viewer.scene.children.find((child: any) => child.name === 'parts-highlight')
			const batched = tint.children.find((child: any) => child.isBatchedMesh)
			return Array.from({ length: batched.instanceCount }, (_, i) => batched.getVisibleAt(i)).filter(Boolean).length
		})).toBe(0)
		await action(page, 'Show').click()
		await expect.poll(async () => (await colours(page)).red).toBeLessThan(wholeRed * 0.02)

		// Another part chosen: the batch goes
		await row(page, /^Other/).click()
		expect(await batch()).toBeNull()
		await expect.poll(async () => (await colours(page)).red).toBeGreaterThan(wholeRed * 0.9)
		expect(errors).toEqual([])
	})
})

test.describe('choosing several parts on a touch screen', () => {
	test.use({ hasTouch: true })
	const chosenRows = (page: Page) => tree(page).locator('[role="treeitem"][aria-selected="true"]')

	/**
	 * A finger put down on a row, moved by `drift` pixels, held there and lifted, and the
	 * click the browser sends after it
	 */
	async function hold(page: Page, name: RegExp, drift = 0) {
		const target = row(page, name)
		const box = await target.boundingBox()
		const at = { pointerType: 'touch', isPrimary: true, pointerId: 7, bubbles: true, clientX: box!.x + 40, clientY: box!.y + box!.height / 2 }
		await target.dispatchEvent('pointerdown', at)
		if (drift > 0) {
			await target.dispatchEvent('pointermove', { ...at, clientY: at.clientY + drift })
		}
		await page.waitForTimeout(650)
		await target.dispatchEvent('pointerup', at)
		await target.dispatchEvent('click', { bubbles: true })
	}

	test('a hold starts choosing several, a tap adds or takes out, and Done ends it', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect(panel(page).getByText('Press and hold a part to choose several')).toBeVisible()

		await row(page, /^Bolt/).tap()
		await hold(page, /^Shaft/)
		await expect(chosenRows(page)).toHaveCount(2)
		await expect(panel(page).getByText('Tap parts to add or take them out')).toBeVisible()
		await expect(panel(page).getByText('Press and hold a part to choose several')).toHaveCount(0)

		await row(page, /^Spacer/).tap()
		await expect(chosenRows(page)).toHaveCount(3)
		await row(page, /^Bolt/).tap()
		await expect(chosenRows(page)).toHaveCount(2)
		await expect(panel(page).locator('.parts-chosen li')).toHaveText(['Shaft › Gear', 'Spacer'])

		// A hold on a row already chosen keeps it chosen
		await hold(page, /^Spacer/)
		await expect(chosenRows(page)).toHaveCount(2)

		await action(page, 'Hide').click()
		await expect(panel(page).getByRole('status').filter({ hasText: '2 hidden' })).toBeVisible()

		await panel(page).getByRole('button', { name: 'Done', exact: true }).click()
		await expect(panel(page).getByText('Tap parts to add or take them out')).toHaveCount(0)
		await expect(chosenRows(page)).toHaveCount(2)
		await row(page, /^Bolt/).tap()
		await expect(chosenRows(page)).toHaveCount(1)

		// Learned: the hint does not come back, now or next time
		await expect(panel(page).getByText('Press and hold a part to choose several')).toHaveCount(0)
		expect(await page.evaluate(() => localStorage.getItem('threedviewer.partsHoldLearned'))).toBe('1')
		expect(errors).toEqual([])
	})

	test('Select all, while choosing several, chooses every row listed', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		await hold(page, /^Shaft/)
		await panel(page).getByRole('button', { name: 'Select all', exact: true }).click()

		await expect(chosenRows(page)).toHaveCount(await tree(page).locator('[role="treeitem"]').count())
		await expect(panel(page).getByText('Tap parts to add or take them out')).toBeVisible()
		expect(errors).toEqual([])
	})

	test('a finger that moves is not a hold, and taking out the last row ends choosing several', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		await row(page, /^Bolt/).tap()
		await hold(page, /^Shaft/, 30)
		await expect(chosenRows(page)).toHaveCount(1)
		await expect(row(page, /^Shaft/)).toHaveAttribute('aria-selected', 'true')
		await expect(panel(page).getByText('Tap parts to add or take them out')).toHaveCount(0)

		await hold(page, /^Spacer/)
		await expect(chosenRows(page)).toHaveCount(2)
		await row(page, /^Shaft/).tap()
		await row(page, /^Spacer/).tap()
		await expect(chosenRows(page)).toHaveCount(0)
		await expect(panel(page).getByText('Tap parts to add or take them out')).toHaveCount(0)
		await row(page, /^Bolt/).tap()
		await row(page, /^Spacer/).tap()
		await expect(chosenRows(page)).toHaveCount(1)
		expect(errors).toEqual([])
	})
})

test.describe('choosing several parts', () => {
	const chosenRows = (page: Page) => tree(page).locator('[role="treeitem"][aria-selected="true"]')

	test('Ctrl-click chooses parts from different rows, which are isolated together and named in the panel', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)
		await expect(tree(page)).toHaveAttribute('aria-multiselectable', 'true')

		await row(page, /^Housing/).locator('.parts-twisty').click()
		await row(page, /^Lid/).click()
		await row(page, /^Shaft/).click({ modifiers: ['ControlOrMeta'] })
		await expect(chosenRows(page)).toHaveCount(2)
		await expect(panel(page).getByText('2 parts chosen')).toBeVisible()
		await expect(panel(page).locator('.parts-chosen li')).toHaveText(['Lid', 'Shaft › Gear'])
		await expect.poll(async () => (await sceneState(page)).tint).toBe(2)

		await action(page, 'Isolate').click()
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'true')
		await expect(row(page, /^Lid/)).toHaveAccessibleName(/isolated/)
		await expect(row(page, /^Shaft/)).toHaveAccessibleName(/isolated/)
		const isolated = await page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			return ['Lid', 'Base', 'Bolt', 'Gear', 'Spacer'].map((name) => viewer.modelRoot.getObjectByName(name).visible)
		})
		expect(isolated).toEqual([true, false, false, true, false])
		await clickNothing(page)
		await expect.poll(async () => (await colours(page)).green).toBeLessThan(20)
		expect((await colours(page)).blue).toBeGreaterThan(200)

		// Chosen again, a second press shows what was showing
		await row(page, /^Lid/).click()
		await row(page, /^Shaft/).click({ modifiers: ['ControlOrMeta'] })
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'true')
		await action(page, 'Isolate').click()
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)

		// Ctrl-click takes one out, and the panel shows the one left
		await row(page, /^Shaft/).click({ modifiers: ['ControlOrMeta'] })
		await expect(chosenRows(page)).toHaveCount(1)
		await expect(panel(page).locator('.parts-detail-name')).toHaveText('Lid')
		expect(errors).toEqual([])
	})

	test('Shift-click chooses a run of rows, which Hide hides together and Show brings back', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)

		await row(page, /^Bolt/).click()
		await row(page, /^Spacer/).click({ modifiers: ['Shift'] })
		await expect(chosenRows(page)).toHaveCount(4)
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-selected', 'false')

		await action(page, 'Hide').click()
		await expect(panel(page).getByRole('status').filter({ hasText: '4 hidden' })).toBeVisible()
		await expect(action(page, 'Show')).toBeVisible()
		const state = await sceneState(page)
		expect([state.bolt, state.shaft, state.housing]).toEqual([false, false, true])

		await action(page, 'Show').click()
		await expect(action(page, 'Hide')).toBeVisible()
		expect((await sceneState(page)).bolt).toBe(true)
		expect(errors).toEqual([])
	})

	test('from the keyboard, Shift with the arrows adds rows and Ctrl+Space takes one out', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		await tree(page).focus()
		await page.keyboard.press('Space')
		await page.keyboard.press('Shift+ArrowDown')
		await page.keyboard.press('Shift+ArrowDown')
		await expect(chosenRows(page)).toHaveCount(3)
		await page.keyboard.press('ControlOrMeta+Space')
		await expect(chosenRows(page)).toHaveCount(2)
		await expect(row(page, /^Shaft/)).toHaveAttribute('aria-selected', 'false')
		// Space alone chooses this row by itself again
		await page.keyboard.press('Space')
		await expect(chosenRows(page)).toHaveCount(1)
		expect(errors).toEqual([])
	})

	test('Ctrl+A in the list chooses every row listed, a filter\'s matches too, and not from the filter box', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		const listed = tree(page).locator('[role="treeitem"]')

		// In the filter box it selects the box's text, as anywhere else
		const filter = panel(page).getByRole('searchbox', { name: 'Filter parts by name or property' })
		await filter.fill('s')
		await filter.press('ControlOrMeta+a')
		await expect(chosenRows(page)).toHaveCount(0)

		const matches = await listed.count()
		expect(matches).toBeGreaterThan(1)
		await tree(page).focus()
		await page.keyboard.press('ControlOrMeta+a')
		await expect(chosenRows(page)).toHaveCount(matches)
		await expect(panel(page).getByText(`${matches} parts chosen`)).toBeVisible()
		await action(page, 'Isolate').click()
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'true')

		// Without a filter, the rows of the tree as it is open
		await filter.fill('')
		await tree(page).focus()
		await page.keyboard.press('ControlOrMeta+a')
		await expect(chosenRows(page)).toHaveCount(await listed.count())
		expect(errors).toEqual([])
	})

	test('Ctrl-click on the model adds the part under it, and a Ctrl-click on nothing keeps the choice', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await expect.poll(async () => (await colours(page)).green).toBeGreaterThan(200)

		const bolt = await screenOf(page, 'Bolt')
		const gear = await screenOf(page, 'Gear')
		expect(bolt.onCanvas && gear.onCanvas).toBe(true)
		await page.mouse.click(bolt.x, bolt.y)
		await expect(chosenRows(page)).toHaveCount(1)
		await page.keyboard.down('ControlOrMeta')
		await page.mouse.click(gear.x, gear.y)
		const { x, y } = await bareCanvas(page)
		await page.mouse.click(x, y)
		await page.keyboard.up('ControlOrMeta')
		await expect(chosenRows(page)).toHaveCount(2)
		await expect(panel(page).locator('.parts-chosen li')).toHaveText(['Bolt', 'Shaft › Gear'])
		expect(errors).toEqual([])
	})
})

test.describe('exporting only the parts showing', () => {
	/** Open the Export section, choose STL, export, and count the downloaded file's triangles */
	async function exportStl(page: Page) {
		const header = panel(page).locator('.section-header[aria-controls="panel-section-export"]')
		if (await header.getAttribute('aria-expanded') !== 'true') await header.click()
		await panel(page).getByLabel('Export model format').selectOption('stl')
		const download = page.waitForEvent('download')
		await panel(page).locator('.export-btn').click()
		const file = fs.readFileSync(await (await download).path())
		return file.readUInt32LE(80)
	}
	const onlyShowing = (page: Page) => panel(page).getByRole('switch', { name: 'Only the parts showing' })

	test('is offered once a part is hidden or isolated, and writes only what is on screen', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		const header = panel(page).locator('.section-header[aria-controls="panel-section-export"]')
		await header.click()
		// Nothing hidden: nothing to offer, and the file holds every part, six cubes
		await expect(onlyShowing(page)).toHaveCount(0)
		expect(await exportStl(page)).toBe(6 * 12)

		await row(page, /^Bolt/).click()
		await action(page, 'Isolate').click()
		await expect(onlyShowing(page)).toHaveAttribute('aria-checked', 'false')
		// Off, an export is still the whole model, and the bolt stays alone after it (the
		// panel shows every part for the export and hides them again)
		expect(await exportStl(page)).toBe(6 * 12)
		await expect.poll(async () => (await sceneState(page)).housing).toBe(false)

		await onlyShowing(page).click()
		await expect(onlyShowing(page)).toHaveAttribute('aria-checked', 'true')
		expect(await exportStl(page)).toBe(12)
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'true')
		expect(await sceneState(page)).toMatchObject({ housing: false, bolt: true })

		// Show all: nothing is hidden, so nothing is offered, and every part is written
		await action(page, 'Show all').click()
		await expect(onlyShowing(page)).toHaveCount(0)
		expect(await exportStl(page)).toBe(6 * 12)
		expect(errors).toEqual([])
	})
	const onlyChosen = (page: Page) => panel(page).getByRole('switch', { name: 'Only the parts chosen' })

	test('only the parts chosen: offered while parts are chosen, and writes them with all inside them', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await panel(page).locator('.section-header[aria-controls="panel-section-export"]').click()
		await expect(onlyChosen(page)).toHaveCount(0)

		// The bolt, and the housing with its lid and base: three cubes of six
		await row(page, /^Bolt/).click()
		await row(page, /^Housing/).click({ modifiers: ['ControlOrMeta'] })
		await expect(onlyChosen(page)).toHaveAttribute('aria-checked', 'false')
		expect(await exportStl(page)).toBe(6 * 12)

		await onlyChosen(page).click()
		expect(await exportStl(page)).toBe(3 * 12)
		// Nothing on screen changed: every part is still drawn
		expect(await sceneState(page)).toMatchObject({ housing: true, bolt: true })

		// With the parts showing too: the housing hidden, the bolt alone is written
		await row(page, /^Housing/).click()
		await action(page, 'Hide').click()
		await row(page, /^Bolt/).click({ modifiers: ['ControlOrMeta'] })
		await onlyShowing(page).click()
		expect(await exportStl(page)).toBe(12)
		expect(errors).toEqual([])
	})

	test('each to its own file: one ZIP of a file per part chosen, each with its part alone', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await panel(page).locator('.section-header[aria-controls="panel-section-export"]').click()
		const eachFile = panel(page).getByRole('switch', { name: 'Each to its own file' })

		// One part chosen: nothing to split
		await row(page, /^Bolt/).click()
		await onlyChosen(page).click()
		await expect(eachFile).toHaveCount(0)

		// The bolt, and the housing: its lid and base
		await row(page, /^Housing/).click({ modifiers: ['ControlOrMeta'] })
		await expect(eachFile).toHaveAttribute('aria-checked', 'false')
		await eachFile.click()
		await panel(page).getByLabel('Export model format').selectOption('stl')
		const download = page.waitForEvent('download')
		await panel(page).locator('.export-btn').click()
		expect((await download).suggestedFilename()).toBe('assembly-parts.zip')
		const { unzipSync } = await import('three/examples/jsm/libs/fflate.module.js')
		const entries = unzipSync(fs.readFileSync(await (await download).path()))
		const triangles = Object.fromEntries(Object.entries(entries).map(([name, bytes]) => [name, Buffer.from(bytes as Uint8Array).readUInt32LE(80)]))
		expect(triangles).toEqual({ 'assembly - Bolt.stl': 12, 'assembly - Housing.stl': 2 * 12 })
		expect(errors).toEqual([])
	})

	test('each to its own file, saved: one overlay for the set, counting the files saved', async ({ page }) => {
		// The folder may take files; the first file's save is held until the overlay is read
		let release = () => {}
		const held = new Promise<void>((resolve) => { release = resolve })
		const puts: string[] = []
		await page.route('**/remote.php/dav/files/alice/**', async (route) => {
			const request = route.request()
			if (request.method() === 'PUT') {
				puts.push(decodeURIComponent(request.url().split('/').pop() ?? ''))
				if (puts.length === 1) {
					await held
				}
				await route.fulfill({ status: 201 })
				return
			}
			const body = request.headers().depth === '0'
				? '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/remote.php/dav/files/alice/models/</d:href><d:propstat><d:prop><oc:permissions>RGDNVCK</oc:permissions></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'
				: '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/remote.php/dav/files/alice/models/</d:href><d:propstat><d:prop><d:displayname>models</d:displayname></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'
			await route.fulfill({ status: 207, contentType: 'application/xml', body })
		})
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await panel(page).locator('.section-header[aria-controls="panel-section-export"]').click()
		await row(page, /^Bolt/).click()
		await row(page, /^Housing/).click({ modifiers: ['ControlOrMeta'] })
		await onlyChosen(page).click()
		await panel(page).getByRole('switch', { name: 'Each to its own file' }).click()
		await panel(page).getByLabel('Export model format').selectOption('stl')
		// Each time the overlay is put on the page, and each step and percentage it shows
		await page.evaluate(() => {
			const win = window as unknown as { overlaysShown: number, overlaySaid: string[] }
			win.overlaysShown = 0
			win.overlaySaid = []
			new MutationObserver((records) => {
				for (const record of records) {
					for (const node of record.addedNodes) {
						if (node instanceof HTMLElement && node.classList.contains('export-progress-overlay')) {
							win.overlaysShown++
						}
					}
				}
				const overlay = document.querySelector('.export-progress-overlay')
				const said = overlay ? `${overlay.querySelector('.export-stage')?.textContent?.trim()} ${overlay.querySelector('.export-percentage')?.textContent?.trim()}` : null
				if (said && win.overlaySaid[win.overlaySaid.length - 1] !== said) {
					win.overlaySaid.push(said)
				}
			}).observe(document.body, { childList: true, subtree: true, characterData: true })
		})

		await panel(page).getByRole('button', { name: 'Save STL next to the model' }).click()

		const overlay = page.locator('.export-progress-overlay')
		await expect(overlay.locator('.export-stage')).toHaveText('Saving file 1 of 2')
		// Both parts written: the set's bar at 80 %, the saves its last fifth
		await expect(overlay.locator('.export-percentage')).toHaveText('80%')
		release()
		await expect(page.getByText('Saved 2 files next to the model')).toBeVisible()
		await expect(overlay).toHaveCount(0)
		// Complete, its bar full, before it closed
		expect(await page.evaluate(() => (window as unknown as { overlaySaid: string[] }).overlaySaid.at(-1))).toBe('Export complete 100%')
		expect(puts).toEqual(['assembly - Bolt.stl', 'assembly - Housing.stl'])
		// Up once for the whole set, not once for each part
		expect(await page.evaluate(() => (window as unknown as { overlaysShown: number }).overlaysShown)).toBe(1)
		expect(errors).toEqual([])
	})

	test('only the parts chosen: Send to Slicer sends those parts', async ({ page }) => {
		const uploads: Buffer[] = []
		await page.route('**/apps/threedviewer/api/slicer/temp*', (route) => {
			uploads.push(route.request().postDataBuffer() ?? Buffer.alloc(0))
			return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, downloadUrl: 'http://127.0.0.1:9/model.stl', fileId: 1 }) })
		})
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await panel(page).locator('.section-header[aria-controls="panel-section-export"]').click()
		await row(page, /^Bolt/).click()
		await row(page, /^Housing/).click({ modifiers: ['ControlOrMeta'] })
		await onlyChosen(page).click()

		await panel(page).getByRole('button', { name: /^Send to Slicer/ }).click()
		await expect(page.locator('.slicer-modal')).toBeVisible()
		await page.locator('.slicer-modal').getByRole('button', { name: /^Open in / }).first().click()

		await expect.poll(() => uploads.length).toBe(1)
		// The bolt, and the housing's lid and base: three cubes of six
		expect(uploads[0].readUInt32LE(80)).toBe(3 * 12)
		expect(errors).toEqual([])
	})

	test('Send to Slicer writes a 3MF of every part, together, whatever Exploded view and Parts show', async ({ page }) => {
		// Three sends, each building a 3MF and waiting on the dialog
		test.slow()
		const uploads: Buffer[] = []
		await page.route('**/apps/threedviewer/api/slicer/temp*', (route) => {
			uploads.push(route.request().postDataBuffer() ?? Buffer.alloc(0))
			return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, downloadUrl: 'http://127.0.0.1:9/model.3mf', fileId: 1 }) })
		})
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		await panel(page).locator('.section-header[aria-controls="panel-section-export"]').click()
		// BambuStudio opens only a 3MF from a link
		const send = async () => {
			const before = uploads.length
			await panel(page).getByRole('button', { name: /^Send to Slicer/ }).click()
			await page.locator('.slicer-modal').getByRole('button', { name: 'Open in BambuStudio' }).click()
			await expect.poll(() => uploads.length).toBe(before + 1)
			await page.locator('.slicer-modal').getByRole('button', { name: 'Close' }).first().click()
			await expect(page.locator('.slicer-modal')).toHaveCount(0)
			// What the 3MF says: its objects and where they are
			const body = uploads[uploads.length - 1]
			const zip = body.subarray(body.indexOf('PK'))
			return strFromU8(unzipSync(new Uint8Array(zip))['3D/3dmodel.model'])
		}
		const whole = await send()
		expect(whole.match(/<object /g)).toHaveLength(6)

		// A part hidden in Parts, without "Only the parts showing": still sent
		await row(page, /^Bolt/).click()
		await action(page, 'Hide').click()
		expect(await send()).toBe(whole)
		await action(page, 'Show').click()

		// Exploded view pulls the parts apart on screen, not in the file
		await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onToggleExplodedView())
		expect(await send()).toBe(whole)
		expect(errors).toEqual([])
	})
})

test.describe('the Parts tree from the keyboard', () => {
	test('is one tab stop, and arrow keys, Enter, Space and the part keys work it', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)
		// The row the keyboard is on is the one the tree names as its active descendant
		const expectActive = async (name: RegExp) => {
			const id = await row(page, name).getAttribute('id')
			await expect(tree(page)).toHaveAttribute('aria-activedescendant', id!)
		}

		// Tab from the filter lands on the tree, once; its first row is the one the keyboard is on
		await panel(page).getByRole('searchbox', { name: 'Filter parts by name' }).focus()
		await page.keyboard.press('Tab')
		await expect(tree(page)).toBeFocused()
		await expectActive(/^Housing/)

		// Down and Up move; the tree keeps the focus and names the row it is on
		await page.keyboard.press('ArrowDown')
		await expectActive(/^Bolt/)
		await page.keyboard.press('ArrowUp')
		await expectActive(/^Housing/)
		await page.keyboard.press('End')
		await expectActive(/^Spacer/)
		await page.keyboard.press('Home')
		await expectActive(/^Housing/)

		// Right opens a group, and a second Right goes into it; Left goes back out and then closes it
		await page.keyboard.press('ArrowRight')
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-expanded', 'true')
		await expect(tree(page).getByRole('treeitem')).toHaveCount(7)
		await page.keyboard.press('ArrowRight')
		await expectActive(/^Lid/)
		await page.keyboard.press('ArrowLeft')
		await expectActive(/^Housing/)
		await page.keyboard.press('ArrowLeft')
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-expanded', 'false')

		// Moving does not choose; Enter chooses, and so does Space
		await expect(tree(page).locator('[aria-selected="true"]')).toHaveCount(0)
		await page.keyboard.press('Enter')
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-selected', 'true')
		await page.keyboard.press('ArrowDown')
		await page.keyboard.press('Space')
		await expect(row(page, /^Bolt/)).toHaveAttribute('aria-selected', 'true')
		await expect(row(page, /^Housing/)).toHaveAttribute('aria-selected', 'false')
		expect((await sceneState(page)).tint).toBe(1)

		// H hides and shows, I isolates, Z zooms: what the buttons below do, from the row the keyboard is on
		await page.keyboard.press('h')
		await expect(row(page, /^Bolt/)).toHaveAccessibleName('Bolt, hidden')
		expect((await sceneState(page)).bolt).toBe(false)
		await page.keyboard.press('h')
		expect((await sceneState(page)).bolt).toBe(true)
		await page.keyboard.press('i')
		await expect(row(page, /^Bolt/)).toHaveAccessibleName('Bolt, isolated')
		expect((await sceneState(page)).housing).toBe(false)
		await page.keyboard.press('i')
		expect((await sceneState(page)).housing).toBe(true)
		const before = (await sceneState(page)).target
		await page.keyboard.press('z')
		// The bolt sits higher than where the camera was looking
		await expect.poll(async () => (await sceneState(page)).target[1]).toBeGreaterThan(before[1] + 0.5)

		// The tools panel is still there: none of those keys was taken for one of its own shortcuts
		await expect(panel(page)).toBeVisible()
		expect(errors).toEqual([])
	})

	test('a screen reader is told what each row is, and the buttons are an ordinary tab stop each', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		await expect(tree(page)).toHaveAttribute('role', 'tree')
		await expect(tree(page).getByRole('treeitem').first()).toHaveAttribute('aria-level', '1')
		await expect(tree(page).getByRole('treeitem').first()).toHaveAttribute('aria-selected', 'false')
		// The eye drawn in a row is for a pointer: the buttons below are what an assistive technology reaches
		await expect(tree(page).getByRole('button')).toHaveCount(0)
		await expect(action(page, 'Hide')).toBeDisabled()

		await row(page, /^Bolt/).click()
		await expect(action(page, 'Hide')).toBeEnabled()
		await action(page, 'Zoom to').focus()
		await page.keyboard.press('Shift+Tab')
		await expect(action(page, 'Isolate')).toBeFocused()
		await page.keyboard.press('Space')
		await expect(action(page, 'Isolate')).toHaveAttribute('aria-pressed', 'true')
		expect(errors).toEqual([])
	})
})

test.describe('large models', () => {
	test('lists three thousand parts without putting three thousand rows in the page', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, MANY)
		await openParts(page)

		await expect(panel(page).getByRole('status').filter({ hasText: '3000 parts' })).toBeVisible()
		const rendered = await tree(page).getByRole('treeitem').count()
		expect(rendered).toBeGreaterThan(5)
		expect(rendered).toBeLessThan(40)
		await expect(row(page, /^Part 1$/)).toHaveAttribute('aria-setsize', '3000')

		// The last row is there to reach: End goes to it and the list scrolls so it is drawn
		await tree(page).focus()
		await page.keyboard.press('End')
		await expect(row(page, /^Part 3000$/)).toBeVisible()
		await expect(row(page, /^Part 3000$/)).toHaveAttribute('aria-posinset', '3000')
		expect(await tree(page).getByRole('treeitem').count()).toBeLessThan(40)

		// A filter reaches a part that is not drawn
		await panel(page).getByRole('searchbox', { name: 'Filter parts by name' }).fill('Part 1234')
		await expect(row(page, /^Part 1234$/)).toBeVisible()
		expect(errors).toEqual([])
	})
})

test.describe('IFC', () => {
	const IFC = { id: 8103, name: 'two-walls.ifc', body: fs.readFileSync(path.join(FIXTURES, 'two-walls.ifc')) }

	test('groups elements by storey, and reads an element\'s properties when it is chosen', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, IFC)
		// Opening the model reads its geometry and nothing else about its elements: they
		// are named, and put under their storeys, when the list is first shown
		const names = () => page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			return viewer.modelRoot.children.map((child: any) => child.name)
		})
		expect((await names()).every((name: string) => name.startsWith('IFC_'))).toBe(true)
		await openParts(page)
		await expect(row(page, /^Level 1/)).toBeVisible()
		expect(await names()).toEqual(['Level 1', 'Level 2'])

		// Elements are grouped by the storey that holds them; a storey with one element is one row
		await expect(tree(page).getByRole('treeitem')).toHaveCount(2)
		await expect(row(page, /^Level 1/)).toHaveAccessibleName('Level 1, Building Storey, 2 parts')
		await expect(row(page, /^Level 2 › Upper wall/)).toBeVisible()
		await row(page, /^Level 1/).locator('.parts-twisty').click()
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, Wall')
		await expect(row(page, /^South wall/)).toBeVisible()

		await row(page, /^North wall/).click()
		const detail = panel(page).locator('.parts-detail')
		await expect(detail.locator('.parts-detail-name')).toHaveText('North wall')
		await expect(detail.locator('.parts-facts').first()).toContainText('Type')
		await expect(detail.locator('.parts-facts').first()).toContainText('Wall')
		await expect(detail.locator('.parts-facts').first()).toContainText('Level 1')

		// The properties come in after the file is read for them
		const pset = detail.locator('details', { hasText: 'Pset_WallCommon' })
		await expect(pset).toBeVisible({ timeout: 15000 })
		await pset.locator('summary').click()
		await expect(pset).toContainText('FireRating')
		await expect(pset).toContainText('2HR')
		await expect(pset).toContainText('IsExternal')
		await expect(pset).toContainText('Yes')
		await expect(detail.locator('details', { hasText: 'Attributes' })).toContainText('Exterior wall')
		// What it is made of: its layers, each with its material and thickness in the file's unit
		const material = detail.locator('details', { hasText: 'Material' })
		await material.locator('summary').click()
		await expect(material).toContainText('Layer 1')
		await expect(material).toContainText('Plaster, 0.0125 m')
		await expect(material).toContainText('Core')
		await expect(material).toContainText('Brick, 0.1875 m')
		// Its quantities, each in the file's unit for its kind
		const quantities = detail.locator('details', { hasText: 'Qto_WallBaseQuantities' })
		await quantities.locator('summary').click()
		await expect(quantities).toContainText(/Width\s*0\.2 m(?![m²³])/)
		await expect(quantities).toContainText(/NetVolume\s*2\.4 m³/)
		// How it is classified: its code and title, under its system
		const classification = detail.locator('details', { hasText: 'Classification' })
		await classification.locator('summary').click()
		await expect(classification).toContainText(/Uniclass 2015\s*Ss_25_10_30 – Wall systems/)
		// The groups it is in
		const groups = detail.locator('details', { hasText: 'Groups' })
		await groups.locator('summary').click()
		await expect(groups).toContainText(/System\s*Envelope \(Building envelope\)/)

		// The other wall has none
		await row(page, /^South wall/).click()
		await expect(detail.getByText('This element has no properties in the file.')).toBeVisible({ timeout: 15000 })
		expect(errors).toEqual([])
	})

	test('the filter finds elements by their property values and Global ID', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, IFC)
		await openParts(page)
		await expect(row(page, /^Level 1/)).toBeVisible()
		const filter = panel(page).getByRole('searchbox', { name: 'Filter parts by name or property' })

		// The file is read for every element's properties on the first search
		await filter.fill('2hr')
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, FireRating: 2HR, Level 1', { timeout: 15000 })
		await expect(tree(page).getByRole('treeitem')).toHaveCount(1)
		await expect(panel(page).getByRole('status').filter({ hasText: /^1 match$/ })).toBeVisible()

		await filter.fill('6fcvxnbb')
		await expect(row(page, /^South wall/)).toHaveAccessibleName('South wall, Global ID: 6FCvXnbbzCWw8lcMd1dR4o, Level 1')

		// An element's attributes are searched as well as its property sets
		await filter.fill('exterior')
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, Description: Exterior wall, Level 1')

		// And what an element is made of
		await filter.fill('concrete')
		await expect(tree(page).getByRole('treeitem')).toHaveCount(1)
		await expect(tree(page).getByRole('treeitem').first()).toHaveAccessibleName(/Upper wall, Material: Concrete C30\/37/)
		await filter.fill('brick')
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, Core: Brick, 0.1875 m, Level 1')
		// A quantity, by its value with its unit
		await filter.fill('2.4 m³')
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, NetVolume: 2.4 m³, Level 1')
		// A classification code
		await filter.fill('Ss_25_10')
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, Uniclass 2015: Ss_25_10_30 – Wall systems, Level 1')
		// A system it is in
		await filter.fill('building envelope')
		await expect(row(page, /^North wall/)).toHaveAccessibleName('North wall, System: Envelope (Building envelope), Level 1')
		await expect(row(page, /^South wall/)).toHaveCount(0)
		expect(errors).toEqual([])
	})

	test('hides every element of a type with its switch, and Show all brings them back', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, IFC)
		await openParts(page)
		await expect(row(page, /^Level 1/)).toBeVisible()
		const walls = () => page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			return ['North wall', 'South wall', 'Upper wall'].map((name) => viewer.modelRoot.getObjectByName(name).visible)
		})

		// Closed until opened, then one switch per type, named by its type and count
		const types = panel(page).locator('.parts-types')
		const wall = types.getByRole('switch', { name: 'Wall, 3' })
		await expect(wall).toBeHidden()
		await types.locator('summary').click()
		await expect(wall).toHaveAttribute('aria-checked', 'true')
		// Closer together than the panel's own switches
		expect(await wall.evaluate((element) => getComputedStyle(element).paddingTop)).toBe('6px')

		await wall.click()
		await expect(wall).toHaveAttribute('aria-checked', 'false')
		expect(await walls()).toEqual([false, false, false])
		await expect(panel(page).getByRole('status').filter({ hasText: '3 hidden' })).toBeVisible()
		await row(page, /^Level 1/).locator('.parts-twisty').click()
		await expect(row(page, /^North wall/)).toHaveAccessibleName(/hidden/)

		// One wall shown with its row: the type is partly shown, and its switch is on
		await row(page, /^North wall/).locator('.parts-eye').click()
		await expect(types.getByRole('switch', { name: 'Wall, 1 of 3 shown' })).toHaveAttribute('aria-checked', 'true')

		await action(page, 'Show all').click()
		await expect(wall).toHaveAttribute('aria-checked', 'true')
		expect(await walls()).toEqual([true, true, true])
		expect(errors).toEqual([])
	})
})

test.describe('STEP', () => {
	const STEP = { id: 8110, name: 'cube-product.step', body: fs.readFileSync(path.join(FIXTURES, 'cube-product.step')) }

	test('shows a part\'s number, description, revision, attributes and measures, and the filter finds it by them', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, STEP)
		await openParts(page)
		await expect(row(page, /^Cube/)).toBeVisible({ timeout: 30000 })

		await row(page, /^Cube/).click()
		const detail = panel(page).locator('.parts-detail')
		const facts = detail.locator('.parts-facts').first()
		await expect(facts).toContainText('Part number')
		await expect(facts).toContainText('CB-100')
		await expect(facts).toContainText('Gauge block, 10 mm')
		await expect(facts).toContainText('Revision')
		const attributes = detail.locator('details', { hasText: 'user defined attributes' })
		await attributes.locator('summary').click()
		await expect(attributes).toContainText('Hardened steel')
		await expect(attributes).toContainText('42')
		// A measure, with its unit
		await expect(attributes).toContainText('Mass')
		await expect(attributes).toContainText('0.00785 kg')

		const filter = panel(page).getByRole('searchbox', { name: 'Filter parts by name or property' })
		await filter.fill('hardened')
		await expect(tree(page).getByRole('treeitem')).toHaveCount(1)
		await expect(tree(page).getByRole('treeitem').first()).toHaveAccessibleName(/^Cube, Material: Hardened steel/)
		await filter.fill('0.00785 kg')
		await expect(tree(page).getByRole('treeitem')).toHaveCount(1)
		await expect(tree(page).getByRole('treeitem').first()).toHaveAccessibleName(/^Cube, Mass: 0\.00785 kg/)
		expect(errors).toEqual([])
	})
})

test.describe('Rhino layers', () => {
	const RHINO = { id: 8104, name: 'layers.3dm', body: fs.readFileSync(path.join(FIXTURES, 'layers.3dm')) }

	test('lists the layers with a switch each, a layer the file hides off, and hides a layer\'s objects', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, RHINO)
		await openParts(page)
		const objects = () => page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			return ['North wall', 'South wall', 'Window', 'Guide'].map((name) => viewer.modelRoot.getObjectByName(name)?.visible)
		})

		const layers = panel(page).locator('.parts-types')
		await expect(layers.locator('summary')).toHaveText('Layers')
		await layers.locator('summary').click()
		await expect(layers.getByRole('switch')).toHaveCount(5)
		// Furniture has no objects of its own: it is listed for those of Chairs, beneath it
		await expect(layers.getByRole('switch')).toHaveText(['Construction, 1', 'Furniture, 1', 'Furniture › Chairs, 1', 'Glass, 1', 'Walls, 2'])
		await expect(layers.getByRole('switch', { name: 'Construction, 1' })).toHaveAttribute('aria-checked', 'false')
		expect(await objects()).toEqual([true, true, true, false])

		const walls = layers.getByRole('switch', { name: 'Walls, 2' })
		await walls.click()
		await expect(walls).toHaveAttribute('aria-checked', 'false')
		expect(await objects()).toEqual([false, false, true, false])
		await walls.click()
		expect(await objects()).toEqual([true, true, true, false])

		// A layer the file hides is shown; Show all, for the walls hidden since, puts it back
		// as the file had it
		await layers.getByRole('switch', { name: 'Construction, 1' }).click()
		expect(await objects()).toEqual([true, true, true, true])
		await walls.click()
		expect(await objects()).toEqual([false, false, true, true])
		await action(page, 'Show all').click()
		await expect(layers.getByRole('switch', { name: 'Construction, 1' })).toHaveAttribute('aria-checked', 'false')
		expect(await objects()).toEqual([true, true, true, false])
		expect(errors).toEqual([])
	})

	test('a parent layer\'s switch hides and shows the objects on the layers beneath it', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, RHINO)
		await openParts(page)
		const chairShown = () => page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			return viewer.modelRoot.getObjectByName('Chair')?.visible
		})

		const layers = panel(page).locator('.parts-types')
		await layers.locator('summary').click()
		const furniture = layers.getByRole('switch', { name: 'Furniture, 1' })
		const chairs = layers.getByRole('switch', { name: 'Furniture › Chairs, 1' })
		expect(await chairShown()).toBe(true)

		await furniture.click()
		await expect(furniture).toHaveAttribute('aria-checked', 'false')
		await expect(chairs).toHaveAttribute('aria-checked', 'false')
		expect(await chairShown()).toBe(false)

		// The sub-layer's own switch shows its objects, and with them the parent's is on
		await chairs.click()
		await expect(furniture).toHaveAttribute('aria-checked', 'true')
		expect(await chairShown()).toBe(true)
		expect(errors).toEqual([])
	})

	const BLOCKS = { id: 8105, name: 'blocks.3dm', body: fs.readFileSync(path.join(FIXTURES, 'blocks.3dm')) }

	test('lists a block under its own layer, starts it hidden on a hidden layer, and hides it by that layer', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, BLOCKS)
		await openParts(page)
		// The chairs, from left to right: shown or not, and named
		const chairs = () => page.evaluate(() => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			const found = []
			viewer.modelRoot.traverse((node) => {
				if (node.userData.objectType === 'InstanceReference') {
					found.push(node)
				}
			})
			return found.sort((a, b) => a.position.x - b.position.x).map((node) => [node.name, node.visible])
		})

		const layers = panel(page).locator('.parts-types')
		await layers.locator('summary').click()
		await expect(layers.getByRole('switch')).toHaveText(['Furniture, 3', 'Stored, 1', 'Walls, 1'])
		await expect(layers.getByRole('switch', { name: 'Stored, 1' })).toHaveAttribute('aria-checked', 'false')
		expect(await chairs()).toEqual([['Corner chair', true], ['', true], ['', true], ['', false]])

		const furniture = layers.getByRole('switch', { name: 'Furniture, 3' })
		await furniture.click()
		await expect(furniture).toHaveAttribute('aria-checked', 'false')
		expect(await chairs()).toEqual([['Corner chair', false], ['', false], ['', false], ['', false]])
		await furniture.click()
		expect(await chairs()).toEqual([['Corner chair', true], ['', true], ['', true], ['', false]])

		// A block of one object is one row, described by its instance
		await row(page, /^Corner chair/).click()
		const facts = panel(page).locator('.parts-detail .parts-facts')
		await expect(facts).toContainText('InstanceReference')
		await expect(facts).toContainText('Furniture')

		// The chair on the hidden layer, switched on, goes back to hidden with Show all
		await layers.getByRole('switch', { name: 'Stored, 1' }).click()
		expect(await chairs()).toEqual([['Corner chair', true], ['', true], ['', true], ['', true]])
		await furniture.click()
		await action(page, 'Show all').click()
		await expect(layers.getByRole('switch', { name: 'Stored, 1' })).toHaveAttribute('aria-checked', 'false')
		expect(await chairs()).toEqual([['Corner chair', true], ['', true], ['', true], ['', false]])
		expect(errors).toEqual([])
	})
})

test.describe('where there are no parts', () => {
	const SCAN = { id: 8104, name: 'cube-rgb.xyz', body: fs.readFileSync(path.join(FIXTURES, 'pointclouds/cube-rgb.xyz')) }

	test('a scan says why its Parts list is off, as the other tools it cannot use do', async ({ page }) => {
		const { errors } = await openViewer(page, server.url, SCAN)
		await panel(page).getByRole('button', { name: 'Parts', exact: true }).click()

		const gated = panel(page).locator('#panel-section-parts button')
		await expect(gated).toHaveAttribute('aria-disabled', 'true')
		await expect(gated).toHaveAttribute('aria-describedby', 'tdv-unavailable-parts')
		await expect(page.locator('#tdv-unavailable-parts')).toContainText('no parts to list or hide')
		await expect(panel(page).getByRole('tree')).toHaveCount(0)
		expect(errors).toEqual([])
	})
})

test.describe('on a phone', () => {
	test('the list is short, and the panel leaves the model in view', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 })
		const { errors } = await openViewer(page, server.url, ASSEMBLY)
		await openParts(page)

		const treeBox = (await tree(page).boundingBox())!
		const panelBox = (await panel(page).boundingBox())!
		// Five rows of 40 px at most, and a sheet that leaves the upper part of the screen to the model
		expect(treeBox.height).toBeLessThanOrEqual(204)
		expect(panelBox.y).toBeGreaterThanOrEqual(800 * 0.29)
		// A row can be touched: it is as tall as a finger needs
		expect((await row(page, /^Bolt/).boundingBox())!.height).toBeGreaterThanOrEqual(40)
		expect(errors).toEqual([])
	})
})
