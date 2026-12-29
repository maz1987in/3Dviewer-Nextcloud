/**
 * How bright a model without a look of its own is in both viewers. Three's lights are in
 * physical units, so lit without allowing for them a white model is grey and a grey one all
 * but black; and lit from (1, 1, 1), the three faces one sees of a cube are one flat shape.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { startServer, openViewer, stlCube, PROJECT_ROOT } from './helpers/viewerServer'
import { texturedFbx } from '../unit/loaders/fixtures/texturedFbx.js'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const GREY = { id: 9600, name: 'cube.stl', body: stlCube(20) }
const WHITE = { id: 9601, name: 'white.fbx', body: texturedFbx([{ name: 'white', color: [1, 1, 1] }]) }

/** The greys that fill a good part of the picture, darkest first: one for each face of a cube. */
const greys = (page: Page, canvas: string) => page.locator(canvas).first().evaluate((element) => {
	const { width, height } = element as HTMLCanvasElement
	const copy = document.createElement('canvas')
	copy.width = width
	copy.height = height
	const context = copy.getContext('2d')!
	context.drawImage(element as HTMLCanvasElement, 0, 0)
	const { data } = context.getImageData(0, 0, width, height)
	// The background is the corner's colour, or nothing at all
	const counts = new Array(256).fill(0)
	for (let i = 0; i < data.length; i += 4) {
		if (data[i + 3] === 255 && data[i] !== data[0]) counts[data[i]]++
	}
	// A face is a few neighbouring greys, as its gloss changes a little across it
	const faces: number[] = []
	let last = -9
	let run: number[] = []
	const close = () => {
		const total = run.reduce((sum, grey) => sum + counts[grey], 0)
		if (total) faces.push(Math.round(run.reduce((sum, grey) => sum + grey * counts[grey], 0) / total))
	}
	counts.forEach((count, grey) => {
		if (count < width * height * 0.001) return
		if (grey - last > 2) {
			close()
			run = []
		}
		run.push(grey)
		last = grey
	})
	close()
	return faces
})

/** Take the full viewer's grid and axes off, whose lines are grey too, and wait until they are gone from the picture. */
const hideLines = (page: Page) => page.evaluate(async () => {
	const { scene } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	scene.traverse((object: any) => { if (object.isLine) object.visible = false })
	// The viewer draws once in each: the first may have been asked for before the lines went
	for (let frame = 0; frame < 3; frame++) {
		await new Promise((resolve) => { requestAnimationFrame(resolve) })
	}
})

/** Each face a grey of its own, and none of them near black */
function expectForm(faces: number[]) {
	expect(faces).toHaveLength(3)
	expect(faces[0]).toBeGreaterThanOrEqual(0x55)
	expect(faces[2]).toBeLessThanOrEqual(0x88)
}

test('a grey cube is grey and has three faces in the full viewer', async ({ page }) => {
	await openViewer(page, server.url, GREY, { user: 'alice', openPanel: false })
	await hideLines(page)
	await expect.poll(async () => (await greys(page, '.three-viewer > canvas')).length).toBe(3)
	expectForm(await greys(page, '.three-viewer > canvas'))
})

test('a grey cube is grey and has three faces in the light viewer', async ({ page }) => {
	await openViewer(page, server.url, GREY, { user: null, publicToken: 'greytok', lite: true })
	await expect.poll(async () => (await greys(page, 'canvas')).length).toBeGreaterThan(0)
	expectForm(await greys(page, 'canvas'))
})

test('a white cube is white and keeps its form in every lighting preset', async ({ page }) => {
	await openViewer(page, server.url, WHITE)
	await hideLines(page)
	const seen: Record<string, number[]> = {}
	let last = await greys(page, '.three-viewer > canvas')
	for (const name of ['Studio', 'Outdoor', 'Dramatic', 'Flat', 'Default']) {
		await page.locator('.slide-out-panel').getByRole('button', { name, exact: true }).click()
		// Drawn in the next frame, which takes a while without a graphics card
		await expect.poll(async () => {
			seen[name] = await greys(page, '.three-viewer > canvas')
			return seen[name].join()
		}, name).not.toBe(last.join())
		last = seen[name]
	}
	for (const [name, faces] of Object.entries(seen)) {
		expect(faces.length, name).toBeGreaterThanOrEqual(3)
		expect(faces[faces.length - 1], name).toBeGreaterThan(0xCC)
		expect(faces[faces.length - 1], name).toBeLessThan(0xFF)
	}
	// No two of them look the same
	const looks = Object.values(seen).map((faces) => faces.join())
	expect(new Set(looks).size).toBe(looks.length)
})

// Rhino surfaces often face away from the viewer, and are drawn on both sides
for (const facing of ['towards', 'away from']) {
	test(`a Rhino surface that faces ${facing} the viewer does not shade itself`, async ({ page }) => {
		const body = fs.readFileSync(path.join(PROJECT_ROOT, 'tests', 'fixtures', 'shapes.3dm'))
		await openViewer(page, server.url, { id: 9602, name: 'shapes.3dm', body }, { user: 'alice', openPanel: false })
		await hideLines(page)
		// The sheet hides nothing of itself from the main light, so its shadow changes nothing
		const changed = await page.evaluate(async (turnOver) => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			const { renderer, scene, camera } = viewer
			const main = scene.children.find((child: any) => child.isDirectionalLight)
			const grab = () => {
				renderer.render(scene, camera.camera.value)
				const { width, height } = renderer.domElement
				const copy = document.createElement('canvas')
				copy.width = width
				copy.height = height
				const context = copy.getContext('2d')!
				context.drawImage(renderer.domElement, 0, 0)
				return context.getImageData(0, 0, width, height).data
			}
			let turned = 0
			scene.traverse((object: any) => {
				if (!turnOver || !object.isMesh || !object.receiveShadow) return
				const { index, attributes: { normal } } = object.geometry
				index.array.reverse()
				index.needsUpdate = true
				for (let i = 0; i < normal.array.length; i++) normal.array[i] *= -1
				normal.needsUpdate = true
				turned++
			})
			const shaded = grab()
			main.castShadow = false
			const plain = grab()
			let model = 0
			let differ = 0
			for (let i = 0; i < plain.length; i += 4) {
				if (plain[i + 3] !== 255 || plain[i] === plain[0]) continue
				model++
				if (Math.abs(plain[i] - shaded[i]) > 6) differ++
			}
			return { turned, model, share: differ / model }
		}, facing === 'away from')
		expect(changed.turned > 0).toBe(facing === 'away from')
		expect(changed.model).toBeGreaterThan(1000)
		expect(changed.share).toBeLessThan(0.02)
	})
}
