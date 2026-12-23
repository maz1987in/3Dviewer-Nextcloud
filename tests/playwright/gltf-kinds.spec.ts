/**
 * Kinds of glTF that need more than three's loader as it comes: materials of the older
 * specular-glossiness kind, which three leaves plain white (src/loaders/gltfSpecularGlossiness.js),
 * and files whose geometry (Meshopt, Draco) or textures (KTX2) need a decoder.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { PROJECT_ROOT, startServer, openViewer } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const KINDS = [
	{ name: 'specular-glossiness', strongest: 'green' },
	{ name: 'meshopt', strongest: 'red' },
	{ name: 'ktx2', strongest: 'blue' },
	{ name: 'draco', strongest: 'blue' },
].map((kind, i) => ({
	...kind,
	model: { id: 9500 + i, name: `${kind.name}.glb`, body: fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/gltf', `${kind.name}.glb`)) },
}))

/** Which colour is at least twice as strong as the others in the middle of the picture, where the cube is */
const colourInTheMiddle = (page: Page, canvas: string) => page.locator(canvas).first().evaluate((element) => {
	const copy = document.createElement('canvas')
	copy.width = copy.height = 1
	const context = copy.getContext('2d')!
	const { width, height } = element as HTMLCanvasElement
	context.drawImage(element as HTMLCanvasElement, width / 2, height / 2, 1, 1, 0, 0, 1, 1)
	const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
	const colours = [['red', red], ['green', green], ['blue', blue]].sort((a, b) => (b[1] as number) - (a[1] as number)) as [string, number][]
	return colours[0][1] > 40 && colours[0][1] > colours[1][1] * 1.6 ? colours[0][0] : `${red} ${green} ${blue}`
})

for (const { name, strongest, model } of KINDS) {
	test(`${name}: opens in its colours in the full viewer`, async ({ page }) => {
		const { errors } = await openViewer(page, server.url, model, { user: 'alice', openPanel: false })

		await expect.poll(() => colourInTheMiddle(page, '.three-viewer > canvas')).toBe(strongest)
		expect(errors).toEqual([])
	})

	test(`${name}: opens in its colours in the light viewer`, async ({ page }) => {
		const { errors } = await openViewer(page, server.url, model, { user: null, publicToken: `kind${model.id}`, lite: true })

		await expect.poll(() => colourInTheMiddle(page, 'canvas')).toBe(strongest)
		expect(errors).toEqual([])
	})
}

test('a file that ends in the middle of a triangle opens, and is measured without it', async ({ page }) => {
	const corners = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]).buffer)
	const triangles = Buffer.from(new Uint16Array([0, 2, 1, 0, 1, 3, 1]).buffer)
	const model = {
		id: 9510,
		name: 'cut-short.gltf',
		body: Buffer.from(JSON.stringify({
			asset: { version: '2.0' },
			scene: 0,
			scenes: [{ nodes: [0] }],
			nodes: [{ mesh: 0 }],
			meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
			accessors: [
				{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] },
				{ bufferView: 1, componentType: 5123, count: 7, type: 'SCALAR' },
			],
			bufferViews: [
				{ buffer: 0, byteLength: corners.length },
				{ buffer: 0, byteOffset: corners.length, byteLength: triangles.length },
			],
			buffers: [{
				byteLength: corners.length + triangles.length,
				uri: `data:application/octet-stream;base64,${Buffer.concat([corners, triangles]).toString('base64')}`,
			}],
		})),
	}

	const { errors } = await openViewer(page, server.url, model, { user: 'alice', openPanel: false })

	const [part] = await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.modelStats.perMesh)
	expect(part).toMatchObject({ faces: 2, surfaceArea: 1, boundaryEdges: 4 })
	expect(errors).toEqual([])
})

test('specular-glossiness: the glossiness texture becomes roughness where it was', async ({ page }) => {
	await openViewer(page, server.url, KINDS[0].model, { user: 'alice', openPanel: false })

	const roughness = await page.evaluate(() => {
		const { modelRoot } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		let material: any
		modelRoot.traverse((node: any) => { material ??= node.material })
		const { image } = material.roughnessMap
		const { data } = image.getContext('2d').getImageData(0, 0, image.width, image.height)
		return { factor: material.roughness, left: data[1] / 255, right: data[(image.width - 1) * 4 + 1] / 255 }
	})

	expect(roughness.factor).toBe(1)
	expect(roughness.left).toBeCloseTo(0.5, 1)
	expect(roughness.right).toBeCloseTo(0.8, 1)
})

for (const { name, model } of KINDS.filter((kind) => ['ktx2', 'draco'].includes(kind.name))) {
	test(`${name}: the decoder's workers are stopped once it is open`, async ({ page }) => {
		let started = 0
		let running = 0
		page.on('worker', (worker) => {
			// The decoders' are made from text; the app's own have an address
			if (!worker.url().startsWith('blob:')) return
			started++
			running++
			worker.on('close', () => { running-- })
		})
		await openViewer(page, server.url, model, { user: 'alice', openPanel: false })

		expect(started).toBeGreaterThan(0)
		await expect.poll(() => running).toBe(0)
	})
}
