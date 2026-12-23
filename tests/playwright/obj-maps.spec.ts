/**
 * An OBJ's maps as they are drawn: a bump map that is flat changes nothing, a mask cuts a
 * leaf out, and one picture is laid as often as its options say. Jest decodes no pictures.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'
import { png, serveCompanions } from './helpers/companions'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** Upright squares in a row, 1 wide and 1.5 apart, each in the material of its name. */
function squares(names: string[]): string {
	return ['mtllib squares.mtl', ...names.flatMap((name, i) => {
		const x = i * 1.5
		const at = i * 4
		return [
			`o ${name}`, `v ${x} 0 0`, `v ${x + 1} 0 0`, `v ${x + 1} 1 0`, `v ${x} 1 0`, 'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1',
			`usemtl ${name}`, `f ${[1, 2, 3, 4].map((n) => `${at + n}/${at + n}`).join(' ')}`,
		]
	})].join('\n')
}

/** What the screen has at places on each square, from its lower left corner at 0, 0 to 1, 1. */
const seen = (page: Page, places: number[][]) => page.evaluate((places) => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const canvas = viewer.renderer.domElement
	const copy = document.createElement('canvas')
	copy.width = canvas.width
	copy.height = canvas.height
	const context = copy.getContext('2d')!
	context.drawImage(canvas, 0, 0)
	const found: Record<string, number[][]> = {}
	viewer.modelRoot.updateMatrixWorld(true)
	viewer.modelRoot.traverse((child: any) => {
		if (!child.isMesh) return
		child.geometry.computeBoundingBox()
		const { min, max } = child.geometry.boundingBox
		found[child.name] = places.map(([u, v]) => {
			const at = min.clone()
			at.x += (max.x - min.x) * u
			at.y += (max.y - min.y) * v
			at.applyMatrix4(child.matrixWorld).project(viewer.camera.camera.value)
			return [...context.getImageData((at.x + 1) / 2 * canvas.width, (1 - at.y) / 2 * canvas.height, 1, 1).data].slice(0, 3)
		})
	})
	return found
}, places)

const farthest = (a: number[], b: number[]) => Math.max(...a.map((value, channel) => Math.abs(value - b[channel])))

test('a flat normal map or height map leaves a surface as it is', async ({ page }) => {
	await serveCompanions(page, {
		'squares.mtl': ['plain', 'normal', 'height'].map((name) => `newmtl ${name}\nKd 0.4 0.4 0.4\n`)
			.join('').replace('newmtl normal', 'newmtl normal\nmap_Bump -bm 1.000000 normal.png').replace('newmtl height', 'newmtl height\nbump height.png'),
		'normal.png': png(16, [128, 128, 255]),
		'height.png': png(16, [128, 128, 128]),
	})
	await openViewer(page, server.url, { id: 9420, name: 'squares.obj', body: squares(['plain', 'normal', 'height']) }, { user: 'alice', openPanel: false })

	await expect.poll(() => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		return viewer.modelRoot.children.map(({ material }: any) => [material.normalMap, material.bumpMap].map(Boolean))
	})).toEqual([[false, false], [true, false], [false, true]])
	await expect.poll(async () => {
		const { plain, normal, height } = await seen(page, [[0.5, 0.5]])
		// Drawn at all, and alike
		return Math.min(...plain[0]) > 30 ? Math.max(farthest(plain[0], normal[0]), farthest(plain[0], height[0])) : 255
	}).toBeLessThan(12)
})

test('a leaf is cut out by its mask, or by its picture\'s own alpha, and a picture is tiled', async ({ page }) => {
	const inMiddle = (x: number, y: number) => Math.hypot(x - 31.5, y - 31.5) < 24
	await serveCompanions(page, {
		'squares.mtl': `newmtl whole
map_Kd green.png
newmtl masked
map_Kd green.png
map_d mask.png
newmtl alpha
map_Kd leaf.png
map_d leaf.png
newmtl tiled
map_Kd -s 4 4 1 halves.png
`,
		'green.png': png(64, [20, 160, 20]),
		'mask.png': png(64, (x, y) => (inMiddle(x, y) ? [255, 255, 255] : [0, 0, 0])),
		'leaf.png': png(64, (x, y) => (inMiddle(x, y) ? [20, 160, 20, 255] : [0, 0, 0, 0])),
		'halves.png': png(64, (x) => (x < 32 ? [200, 20, 20] : [20, 20, 200])),
	})
	await openViewer(page, server.url, { id: 9421, name: 'squares.obj', body: squares(['whole', 'masked', 'alpha', 'tiled']) }, { user: 'alice', openPanel: false })

	const green = ([r, g, b]: number[]) => g > r * 1.5 && g > b * 1.5
	// Behind a corner cut out is the page, not the black of what was cut
	const background = (colour: number[]) => Math.min(...colour) > 100
	const kind = (colour: number[]) => (green(colour) ? 'green' : background(colour) ? 'page' : colour[0] > colour[2] * 1.5 ? 'red' : colour[2] > colour[0] * 1.5 ? 'blue' : 'other')
	await expect.poll(async () => {
		const { whole, masked, alpha, tiled } = await seen(page, [[0.5, 0.5], [0.04, 0.04], [0.0625, 0.5], [0.1875, 0.5], [0.3125, 0.5]])
		return [whole.slice(0, 2), masked.slice(0, 2), alpha.slice(0, 2), tiled.slice(2)].map((places) => places.map(kind))
	}).toEqual([['green', 'green'], ['green', 'page'], ['green', 'page'], ['red', 'blue', 'red']])
})
