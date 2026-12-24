import type { Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

/**
 * Enter VR through the whole app, with three.js's own WebXR code, against a stand-in for a
 * headset: a session whose two eyes are drawn side by side on the page's canvas, a head and
 * two controllers the test moves. The model is in front of the person at its size, nothing is
 * cut off near them, the sticks move them and B leaves. The unit suites cover the numbers.
 *
 * What this cannot do: say how it is to wear. No real headset or controller was used.
 */
import { expect, test } from '@playwright/test'
import { openViewer, PROJECT_ROOT, startServer, stlCube } from './helpers/viewerServer'

/** The headset's display, as the canvas shows it: one eye beside the other. */
const EYE = { width: 480, height: 480 }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => {
	server = await startServer()
})
test.afterAll(async () => {
	await server.close()
})

/** A browser with a headset. `window.__headset` has the head's place and tilt, the controllers and what three.js asked for. */
async function withHeadset(page: Page) {
	await page.addInitScript((size) => {
		const w = window as any
		const pad = (handedness: string) => ({
			handedness,
			targetRayMode: 'tracked-pointer',
			gamepad: { mapping: 'xr-standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 6 }, () => ({ pressed: false })) },
		})
		const headset = w.__headset = { at: [0, 1.6, 0], pitch: 0, controllers: [pad('left'), pad('right')], state: { depthNear: 0.1, depthFar: 1000 }, frames: 0, ended: false }

		class Layer {
			framebufferWidth = size.width * 2
			framebufferHeight = size.height
			// None of its own: three.js draws on the canvas
			framebuffer = undefined
			getViewport = (view: any) => ({ x: view.eye === 'left' ? 0 : size.width, y: 0, ...size })
		}
		w.XRWebGLLayer = Layer
		delete w.XRWebGLBinding
		;(WebGL2RenderingContext.prototype as any).makeXRCompatible = async () => {}

		/** An eye's pose: `side` metres to the right of the head, looking `pitch` up. */
		const pose = (side: number) => {
			const [c, s] = [Math.cos(headset.pitch), Math.sin(headset.pitch)]
			const [x, y, z] = headset.at
			return { matrix: new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, x + side, y, z, 1]) }
		}
		/** 90 degrees across, for the clipping range the session was given. */
		const projection = () => {
			const { depthNear: n, depthFar: f } = headset.state
			return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0])
		}
		class Session extends EventTarget {
			inputSources = headset.controllers
			visibilityState = 'visible'
			requestReferenceSpace = async () => new EventTarget()
			updateRenderState(state: any) {
				Object.assign(headset.state, state)
			}

			requestAnimationFrame(callback: any) {
				return requestAnimationFrame((time) => {
					if (headset.ended) {
						return
					}
					headset.frames++
					callback(time, {
						session: this,
						getViewerPose: () => ({
							transform: pose(0),
							views: [['left', -0.032], ['right', 0.032]].map(([eye, side]) => ({ eye, transform: pose(side as number), projectionMatrix: projection() })),
						}),
					})
					// The canvas keeps what is drawn on it only until the page shows it
					headset.look?.()
				})
			}

			cancelAnimationFrame(id: number) {
				cancelAnimationFrame(id)
			}

			async end() {
				headset.ended = true
				this.dispatchEvent(new Event('end'))
			}
		}
		Object.defineProperty(navigator, 'xr', {
			configurable: true,
			value: {
				isSessionSupported: async (mode: string) => mode === 'immersive-vr',
				requestSession: async () => {
					headset.ended = false
					return new Session()
				},
			},
		})
	}, EYE)
}

/** Wait until the headset has drawn a few frames more. */
async function frames(page: Page, count = 5) {
	const from = await page.evaluate(() => (window as any).__headset.frames)
	await page.waitForFunction((to) => (window as any).__headset.frames >= to, from + count)
}

/** A glTF box of 10 x 12 x 10 cm, in metres as every glTF is. */
function mug(): string {
	const [x, y] = [0.05, 0.12]
	const corners = [[-x, 0, -x], [x, 0, -x], [x, y, -x], [-x, y, -x], [-x, 0, x], [x, 0, x], [x, y, x], [-x, y, x]]
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	const points = quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]).flatMap((i) => corners[i])
	const bytes = Buffer.from(new Float32Array(points).buffer)
	return JSON.stringify({
		asset: { version: '2.0' },
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
		materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.3, 0.05, 0.02, 1], metallicFactor: 0 } }],
		accessors: [{ bufferView: 0, componentType: 5126, count: points.length / 3, type: 'VEC3', min: [-x, 0, -x], max: [x, y, x] }],
		bufferViews: [{ buffer: 0, byteLength: bytes.length }],
		buffers: [{ byteLength: bytes.length, uri: `data:application/octet-stream;base64,${bytes.toString('base64')}` }],
	})
}

/** What the left eye sees: a picture, where across its middle something is drawn, and how much in its right third. */
async function leftEye(page: Page) {
	return page.evaluate((size) => new Promise<{ row: boolean[], right: number, picture: string }>((resolve) => {
		const headset = (window as any).__headset
		headset.look = () => {
			headset.look = null
			const drawn = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
			const canvas = Object.assign(document.createElement('canvas'), size)
			const context = canvas.getContext('2d') as CanvasRenderingContext2D
			context.drawImage(drawn, 0, drawn.height - size.height, size.width, size.height, 0, 0, size.width, size.height)
			// The background is white; the row across the middle, where something is drawn
			const { data } = context.getImageData(0, size.height / 2, size.width, 1)
			const row = Array.from({ length: size.width }, (_, x) => data[x * 4] < 200)
			const side = context.getImageData(size.width * 2 / 3, 0, size.width / 3, size.height).data
			const right = side.filter((value, i) => i % 4 === 0 && value < 250).length
			resolve({ row, right, picture: canvas.toDataURL() })
		}
	}), EYE)
}

/** How many pixels across the thing in the middle of the left eye is. */
async function widthInTheMiddle(page: Page, name: string) {
	await frames(page)
	const { row, picture } = await leftEye(page)
	await test.info().attach(name, { body: Buffer.from(picture.split(',')[1], 'base64'), contentType: 'image/png' })
	// The eye is 32 mm to the left of the head: what the head faces is a little to the right
	const start = row.findIndex((dark, x) => dark && x >= EYE.width / 2)
	const from = row.lastIndexOf(false, start) + 1
	const to = row.indexOf(false, start)
	return (to === -1 ? EYE.width : to) - from
}

test('a part in millimetres is in front of the person, at its size, and the sticks move them to it', async ({ page }) => {
	await withHeadset(page)
	const { errors } = await openViewer(page, server.url, { id: 8301, name: 'cube.stl', body: stlCube(100) }, { user: 'alice', openPanel: false })
	await page.getByRole('button', { name: 'Enter VR' }).click()
	await frames(page)
	await widthInTheMiddle(page, 'start')

	// The middle of the part: 70 cm ahead and 65 cm below the eyes
	await page.evaluate(() => {
		(window as any).__headset.pitch = -Math.atan2(0.65, 0.7)
	})
	const width = await widthInTheMiddle(page, 'part')
	// 10 cm at just under a metre, in an eye 90 degrees across: 25 pixels, and a little for its nearer side
	expect(width).toBeGreaterThan(20)
	expect(width).toBeLessThan(40)

	// Leaning in to 10 cm from its front: not cut off
	await page.evaluate(() => Object.assign((window as any).__headset, { at: [0, 0.95, -0.55], pitch: 0 }))
	const near = await widthInTheMiddle(page, 'close by')
	expect(near).toBeGreaterThan(220)
	expect(near).toBeLessThan(260)

	// Walking back with the stick
	await page.evaluate(() => {
		(window as any).__headset.controllers[0].gamepad.axes[3] = 1
	})
	await frames(page, 10)
	await page.evaluate(() => {
		(window as any).__headset.controllers[0].gamepad.axes[3] = 0
	})
	expect(await widthInTheMiddle(page, 'walked back')).toBeLessThan(near / 2)
	expect(errors).toEqual([])
})

test('a mug in metres stands there without the viewer\'s 10 m grid and axes through the person', async ({ page }) => {
	await withHeadset(page)
	const { errors } = await openViewer(page, server.url, { id: 8303, name: 'mug.gltf', body: mug() }, { user: 'alice', openPanel: false })
	await page.getByRole('button', { name: 'Enter VR' }).click()
	await page.evaluate(() => {
		(window as any).__headset.pitch = -Math.atan2(0.65, 0.7)
	})
	expect(await widthInTheMiddle(page, 'mug')).toBeGreaterThan(20)
	// The sign is to the left, and nothing is to the right
	expect((await leftEye(page)).right).toBe(0)
	expect(errors).toEqual([])
})

test('B leaves VR, and the page draws the model as before', async ({ page }) => {
	await withHeadset(page)
	const { errors } = await openViewer(page, server.url, { id: 8302, name: 'cube.stl', body: stlCube(100) }, { user: 'alice', openPanel: false })
	const enter = page.getByRole('button', { name: 'Enter VR' })
	await enter.click()
	await frames(page)
	await expect(page.getByRole('button', { name: 'Exit VR' })).toBeVisible()

	await page.evaluate(() => {
		(window as any).__headset.controllers[1].gamepad.buttons[5].pressed = true
	})
	await expect(enter).toBeVisible()
	expect(await page.evaluate(() => (window as any).__headset.ended)).toBe(true)
	await test.info().attach('after', { body: await page.screenshot(), contentType: 'image/png' })
	expect(errors).toEqual([])
})

test('a drawing is looked at after VR as it was before', async ({ page }) => {
	await withHeadset(page)
	const plate = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/drawings/plate.dxf'))
	const { errors } = await openViewer(page, server.url, { id: 8304, name: 'plate.dxf', body: plate }, { user: 'alice', openPanel: false })
	const view = () => page.evaluate(() => {
		const { camera, controls } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.camera
		return [...camera.value.position.toArray(), ...controls.value.target.toArray()]
	})
	const before = await view()

	await page.getByRole('button', { name: 'Enter VR' }).click()
	await page.evaluate(() => Object.assign((window as any).__headset, { at: [0.4, 1.2, -0.3], pitch: -0.5 }))
	await frames(page, 10)
	await page.getByRole('button', { name: 'Exit VR' }).click()
	await expect(page.getByRole('button', { name: 'Enter VR' })).toBeVisible()
	await page.waitForTimeout(500)

	const after = await view()
	after.forEach((value, i) => expect(value).toBeCloseTo(before[i], 3))
	expect(errors).toEqual([])
})
