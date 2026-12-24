/**
 * The edges of a part drawn over its shading, in both viewers: which files open with them,
 * what the switch remembers, and that they go wherever the part does and into no export.
 * Which lines a shape has is pinned in tests/unit/edges/.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'node:fs'
import { startServer, openViewer, stlCube, PROJECT_ROOT, type Viewer, type ViewerModel } from './helpers/viewerServer'

const CUBE_STEP: ViewerModel = { id: 7801, name: 'cube.step', body: fs.readFileSync(`${PROJECT_ROOT}/tests/fixtures/cube.step`) }
const CUBE_STL: ViewerModel = { id: 7802, name: 'cube.stl', body: stlCube(10) }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

async function open(page: Page, model: ViewerModel, viewer: Viewer = {}) {
	await page.route('**/apps/threedviewer/settings', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: {} }) }))
	return openViewer(page, server.url, model, { user: 'alice', ...viewer })
}

/** How many edges each mesh is drawn with, of those that show any. */
const edges = (page: Page, lite = false) => page.evaluate((isLite) => {
	const viewer = isLite
		? (document.querySelector('#threedviewer-public') as any)._vnode.component.subTree.component.proxy
		: (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const groups = viewer.scene.children.filter((child: any) => child.name === 'model-edges')
	return groups.flatMap((group: any) => group.children.filter((line: any) => line.visible && (line.layers.mask & 1)).map((line: any) => line.geometry.index.count / 2))
}, lite)

const edgesSwitch = (page: Page) => page.locator('.slide-out-panel').getByRole('switch', { name: 'Edges', exact: true })
const link = (view: object) => `1.${Buffer.from(JSON.stringify({ c: { p: [30, 40, 50], t: [0, 0, 0], z: 1, o: 0 }, ...view })).toString('base64url')}`

// The tools panel stays open for the next page, where opening it again would close it
const PANEL_OPEN = { openPanel: false }

test('a CAD file opens with its edges, and a mesh without, each as last chosen', async ({ page }) => {
	const { errors } = await open(page, CUBE_STEP)
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'true')
	await expect.poll(() => edges(page)).toEqual([12])

	await edgesSwitch(page).click()
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'false')
	await expect.poll(() => edges(page)).toEqual([])

	// A mesh has its own choice: off, until it is switched on
	await open(page, CUBE_STL, PANEL_OPEN)
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'false')
	expect(await edges(page)).toEqual([])
	await edgesSwitch(page).click()
	await expect.poll(() => edges(page)).toEqual([12])

	await open(page, CUBE_STEP, PANEL_OPEN)
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'false')
	await open(page, CUBE_STL, PANEL_OPEN)
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'true')
	expect(errors).toEqual([])
})

test('they are drawn on the screen, in Clay and X-ray too, and cut with the part', async ({ page }) => {
	const { errors } = await open(page, CUBE_STEP, { openPanel: false })
	await expect.poll(() => edges(page)).toEqual([12])
	/** How many pixels differ between the model with its edges and without. */
	const drawn = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const group = viewer.scene.children.find((child: any) => child.name === 'model-edges')
		const camera = viewer.camera.camera.value
		const gl = viewer.renderer.getContext()
		const picture = (shown: boolean) => {
			group.visible = shown
			viewer.renderer.render(viewer.scene, camera)
			const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
			gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
			return pixels
		}
		const [without, withThem] = [picture(false), picture(true)]
		let count = 0
		for (let i = 0; i < without.length; i += 4) {
			if (Math.abs(without[i] - withThem[i]) + Math.abs(without[i + 1] - withThem[i + 1]) > 30) count++
		}
		return count
	})
	const viewerDoes = (what: string) => page.evaluate(`(() => { const viewer = window.__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer; ${what} })()`)

	const whole = await drawn()
	expect(whole).toBeGreaterThan(200)
	for (const mode of ['clay', 'xray']) {
		await viewerDoes(`viewer.setRenderMode('${mode}')`)
		expect(await drawn()).toBeGreaterThan(200)
	}
	await viewerDoes('viewer.setRenderMode("standard"); viewer.clippingPlane.toggle(); viewer.clippingPlane.setPosition(-1)')
	const kept = await drawn()
	await viewerDoes('viewer.clippingPlane.toggleFlip()')
	// One side of the plane is all of the cube and the other none of it, edges and all
	expect(Math.min(kept, await drawn())).toBe(0)
	expect(errors).toEqual([])
})

test('they go where the part goes, and hide with it', async ({ page }) => {
	await open(page, CUBE_STEP, { openPanel: false })
	await expect.poll(() => edges(page)).toEqual([12])
	const apart = await page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		viewer.modelRoot.position.x += 25
		viewer.modelRoot.rotation.z = 1
		viewer.renderer.render(viewer.scene, viewer.camera.camera.value)
		const line = viewer.scene.children.find((child: any) => child.name === 'model-edges').children[0]
		let mesh: any
		viewer.modelRoot.traverse((child: any) => { mesh ??= child.isMesh ? child : null })
		return line.matrixWorld.elements.map((n: number, i: number) => Math.abs(n - mesh.matrixWorld.elements[i])).reduce((a: number, b: number) => a + b)
	})
	expect(apart).toBe(0)
	await page.evaluate(() => { (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.modelRoot.visible = false })
	await expect.poll(() => edges(page)).toEqual([])
})

/** A cube in a cube beside it, as a part modelled inside another is in a glTF. */
function boltInHousing(): ViewerModel {
	const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	const triangles = Buffer.from(new Float32Array(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => corners[i]))).buffer)
	return {
		id: 7804,
		name: 'housing.gltf',
		body: JSON.stringify({
			asset: { version: '2.0' },
			scene: 0,
			scenes: [{ nodes: [0] }],
			nodes: [{ name: 'Housing', mesh: 0, children: [1] }, { name: 'Bolt', mesh: 0, translation: [2, 0, 0] }],
			meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
			buffers: [{ byteLength: triangles.length, uri: `data:application/octet-stream;base64,${triangles.toString('base64')}` }],
			bufferViews: [{ buffer: 0, byteLength: triangles.length }],
			accessors: [{ bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }],
		}),
	}
}

test('isolating a part inside another leaves no edges of the one around it', async ({ page }) => {
	const { errors } = await open(page, boltInHousing(), { query: `view=${link({ b: 1 })}` })
	await expect.poll(() => edges(page)).toEqual([12, 12])
	const panel = page.locator('.slide-out-panel')
	await panel.getByRole('button', { name: 'Parts', exact: true }).click()
	await panel.getByRole('treeitem', { name: /^Bolt/ }).click()
	await panel.getByRole('button', { name: 'Isolate', exact: true }).click()
	await expect.poll(() => edges(page)).toEqual([12])
	expect(errors).toEqual([])
})

/**
 * How much each edge between two faces one sees stands out from the faces: the contrast
 * ratio of its pixels with the line and without, the best near its middle. The outline of
 * the part is left out, as it stands out from the background anyway.
 */
const contrasts = (page: Page, lite: boolean) => page.evaluate((isLite) => {
	const viewer = isLite
		? (document.querySelector('#threedviewer-public') as any)._vnode.component.subTree.component.proxy
		: (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const { scene } = viewer
	const renderer = viewer.renderer
	const camera = isLite ? viewer.camera : viewer.camera.camera.value
	const group = scene.children.find((child: any) => child.name === 'model-edges')
	const gl = renderer.getContext()
	const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
	const picture = (shown: boolean) => {
		group.visible = shown
		renderer.render(scene, camera)
		const pixels = new Uint8Array(width * height * 4)
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
		return pixels
	}
	const [without, withThem] = [picture(false), picture(true)]
	const light = (pixels: Uint8Array, at: number) => [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
		const c = pixels[at + i] / 255
		return sum + share * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
	}, 0)

	const line = group.children[0]
	const { position } = line.geometry.attributes
	const corner = (i: number) => camera.position.clone().fromBufferAttribute(position, line.geometry.index.getX(i)).applyMatrix4(line.matrixWorld)
	const ends = Array.from({ length: line.geometry.index.count }, (_, i) => corner(i))
	const centre = ends.reduce((sum, end) => sum.add(end), camera.position.clone().set(0, 0, 0)).divideScalar(ends.length)
	const found: number[] = []
	for (let i = 0; i < ends.length; i += 2) {
		const middle = ends[i].clone().add(ends[i + 1]).divideScalar(2)
		const toCamera = camera.position.clone().sub(middle)
		// The two faces of a cube meeting in an edge face the ways its middle lies from the centre
		const out = middle.clone().sub(centre).toArray()
		if (!out.every((n: number, axis: number) => Math.abs(n) < 1e-3 || n * toCamera.toArray()[axis] > 0)) continue
		const at = middle.project(camera)
		const [px, py] = [Math.round((at.x + 1) / 2 * width), Math.round((at.y + 1) / 2 * height)]
		let best = 1
		for (let y = py - 3; y <= py + 3; y++) {
			for (let x = px - 3; x <= px + 3; x++) {
				const [a, b] = [light(without, (y * width + x) * 4), light(withThem, (y * width + x) * 4)]
				best = Math.max(best, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05))
			}
		}
		found.push(best)
	}
	return found
}, lite)

for (const lite of [false, true]) {
	test(`they stand out from a part with no colour of its own, in the ${lite ? 'light' : 'full'} viewer`, async ({ page }) => {
		await open(page, CUBE_STEP, lite ? { user: null, publicToken: 'share', lite, openPanel: false } : { openPanel: false })
		await expect.poll(() => edges(page, lite)).toEqual([12])
		const between = await contrasts(page, lite)
		expect(between).toHaveLength(3)
		expect(Math.min(...between)).toBeGreaterThan(1.8)
	})
}

/** A square sheet of 2 x cells x cells triangles as a binary STL: more than are worked out on the page. */
function sheet(cells: number): Buffer {
	const stl = Buffer.alloc(84 + cells * cells * 100)
	stl.writeUInt32LE(cells * cells * 2, 80)
	let at = 84
	for (let x = 0; x < cells; x++) {
		for (let y = 0; y < cells; y++) {
			for (const corners of [[[0, 0], [1, 0], [1, 1]], [[0, 0], [1, 1], [0, 1]]]) {
				corners.forEach(([dx, dy], i) => {
					stl.writeFloatLE(x + dx, at + 12 + i * 12)
					stl.writeFloatLE(y + dy, at + 16 + i * 12)
				})
				at += 50
			}
		}
	}
	return stl
}

test('a large model\'s edges are found by the worker', async ({ page }) => {
	const workers: string[] = []
	page.on('worker', (worker) => workers.push(worker.url()))
	const { errors } = await open(page, { id: 7803, name: 'sheet.stl', body: sheet(120) }, { query: `view=${link({ b: 1 })}` })
	// The outline of the sheet, a line a cell
	await expect.poll(() => edges(page), { timeout: 15000 }).toEqual([480])
	expect(workers.filter((url) => /edges-worker-/.test(url))).toHaveLength(1)
	expect(errors).toEqual([])
})

test('an exported part has no edges in it', async ({ page }) => {
	await open(page, CUBE_STEP)
	await expect.poll(() => edges(page)).toEqual([12])
	const [download] = await Promise.all([
		page.waitForEvent('download', { timeout: 20000 }),
		page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onExportModel('glb')),
	])
	const glb = fs.readFileSync(await download.path())
	const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString())
	const primitives = json.meshes.flatMap((mesh: any) => mesh.primitives)
	expect(primitives).toHaveLength(1)
	expect(primitives[0].mode ?? 4).toBe(4)
})

test('a view link shows them as its sender did, and chooses nothing for its reader', async ({ page }) => {
	await open(page, CUBE_STL, { query: `view=${link({ b: 1 })}` })
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'true')
	await expect.poll(() => edges(page)).toEqual([12])
	expect(await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.getViewState().edges)).toBe(true)
	expect(await page.evaluate(() => localStorage.getItem('threedviewer.edges'))).toBeNull()

	// An older link says nothing of them
	await open(page, CUBE_STEP, { ...PANEL_OPEN, query: `view=${link({})}` })
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'true')
	await open(page, CUBE_STL, PANEL_OPEN)
	await expect(edgesSwitch(page)).toHaveAttribute('aria-checked', 'false')
})

test('a public link shows them for a CAD file, unless its view link does not', async ({ page }) => {
	const visitor = { user: null, publicToken: 'share', lite: true, openPanel: false }
	await open(page, CUBE_STEP, visitor)
	await expect.poll(() => edges(page, true)).toEqual([12])
	await open(page, CUBE_STL, visitor)
	await page.waitForTimeout(1500)
	expect(await edges(page, true)).toEqual([])
	await open(page, CUBE_STEP, { ...visitor, query: `view=${link({ b: 0 })}` })
	await page.waitForTimeout(1500)
	expect(await edges(page, true)).toEqual([])
	await open(page, CUBE_STL, { ...visitor, query: `view=${link({ b: 1 })}` })
	await expect.poll(() => edges(page, true)).toEqual([12])
})
