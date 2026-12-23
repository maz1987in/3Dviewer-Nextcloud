/**
 * What an FBX looks like without some of its pictures, and with pictures of several sizes.
 * The stand-in for a missing one was taken off by its size, which a picture has only once
 * the browser has decoded it, so this is not to be seen in Jest.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'
import { png, serveCompanions } from './helpers/companions'
import { texturedFbx } from '../unit/loaders/fixtures/texturedFbx.js'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** Each part's material, and the colour the screen has where its middle is. */
const parts = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const canvas = viewer.renderer.domElement
	const copy = document.createElement('canvas')
	copy.width = canvas.width
	copy.height = canvas.height
	const context = copy.getContext('2d')!
	context.drawImage(canvas, 0, 0)
	const found: Record<string, any> = {}
	viewer.modelRoot.updateMatrixWorld(true)
	viewer.modelRoot.traverse((child: any) => {
		if (!child.isMesh) return
		child.geometry.computeBoundingSphere()
		const at = child.geometry.boundingSphere.center.clone().applyMatrix4(child.matrixWorld).project(viewer.camera.camera.value)
		const [r, g, b] = context.getImageData((at.x + 1) / 2 * canvas.width, (1 - at.y) / 2 * canvas.height, 1, 1).data
		found[child.name] = { pixel: [r, g, b], picture: child.material.map?.image?.width ?? null, opacity: child.material.opacity, transparent: child.material.transparent }
	})
	return found
})

const GREY = [0.8, 0.8, 0.8]
const RED = [0.8, 0.1, 0.1]

test('a part whose picture is missing has the file\'s colour, not a stand-in\'s', async ({ page }) => {
	await serveCompanions(page, {})
	const body = texturedFbx([
		{ name: 'plain', color: GREY },
		{ name: 'body', color: GREY, textures: { DiffuseColor: 'body.png' } },
	])
	const { errors } = await openViewer(page, server.url, { id: 9410, name: 'body.fbx', body }, { user: 'alice', openPanel: false })

	// Drawn as the part beside it is, which names no picture
	await expect.poll(async () => {
		const { plain, body: missing } = await parts(page)
		return Math.max(...plain.pixel.map((value: number, channel: number) => Math.abs(value - missing.pixel[channel]))) < 30 && Math.min(...plain.pixel) > 60
	}).toBe(true)
	const { plain, body: missing } = await parts(page)
	expect([plain.picture, missing.picture]).toEqual([null, null])
	await expect(page.getByText('A texture could not be loaded: body.png')).toBeVisible()
	expect(errors).toEqual([])
})

test('a part whose picture can\'t be shown has the file\'s colour', async ({ page }) => {
	await serveCompanions(page, { 'cut.png': png(16, [40, 40, 200]).subarray(0, 20) })
	const tga = Buffer.from([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 24, 0, 200, 40, 40]).toString('base64')
	const body = texturedFbx([
		{ name: 'beside', color: RED, textures: { DiffuseColor: 'cut.png' } },
		{ name: 'inside', color: RED, textures: { DiffuseColor: 'inside.tga' }, embedded: { 'inside.tga': tga } },
	])
	await openViewer(page, server.url, { id: 9413, name: 'body.fbx', body }, { user: 'alice', openPanel: false })

	await expect.poll(async () => {
		const { beside, inside } = await parts(page)
		return [beside, inside].map(({ pixel: [r, g] }) => r > 90 && r > g * 2)
	}).toEqual([true, true])
	await expect(page.getByText('2 textures could not be loaded')).toBeVisible()
})

test('a part whose normal map is missing is lit as one without', async ({ page }) => {
	await serveCompanions(page, {})
	const body = texturedFbx([{ name: 'body', color: RED, textures: { NormalMap: 'normal.png' } }])
	await openViewer(page, server.url, { id: 9411, name: 'body.fbx', body }, { user: 'alice', openPanel: false })

	await expect.poll(async () => {
		const [r, g] = (await parts(page)).body.pixel
		return r > 90 && r > g * 2
	}).toBe(true)
})

test('a part with a smaller picture than the rest is as solid as they are', async ({ page }) => {
	await serveCompanions(page, { 'body.png': png(2048, [200, 40, 40]), 'eye.png': png(512, [40, 40, 200]) })
	const body = texturedFbx([
		{ name: 'body', color: GREY, textures: { DiffuseColor: 'body.png' } },
		{ name: 'eye', color: GREY, textures: { DiffuseColor: 'eye.png' } },
	])
	await openViewer(page, server.url, { id: 9412, name: 'figure.fbx', body }, { user: 'alice', openPanel: false })

	await expect.poll(async () => Object.values(await parts(page)).map(({ picture }) => picture)).toEqual([2048, 512])
	const { body: large, eye: small } = await parts(page)
	expect(large).toMatchObject({ opacity: 1, transparent: false })
	expect(small).toMatchObject({ opacity: 1, transparent: false })
	await expect.poll(async () => {
		const [r, , b] = (await parts(page)).eye.pixel
		return b > r * 2
	}).toBe(true)
})
