/**
 * What an FBX looks like without some of its pictures, and with pictures of several sizes.
 * The stand-in for a missing one was taken off by its size, which a picture has only once
 * the browser has decoded it, so this is not to be seen in Jest.
 */
import { test, expect, type Page } from '@playwright/test'
import zlib from 'zlib'
import { startServer, openViewer } from './helpers/viewerServer'
import { texturedFbx } from '../unit/loaders/fixtures/texturedFbx.js'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** A picture of one colour, `size` pixels on a side. */
function png(size: number, colour: number[]): Buffer {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type), data])
		const out = Buffer.alloc(body.length + 8)
		out.writeUInt32BE(data.length, 0)
		body.copy(out, 4)
		out.writeUInt32BE(zlib.crc32(body), body.length + 4)
		return out
	}
	const header = Buffer.alloc(13)
	header.writeUInt32BE(size, 0)
	header.writeUInt32BE(size, 4)
	header.set([8, 2, 0, 0, 0], 8)
	const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: size }, () => Buffer.from(colour))])
	const rows = zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', header), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))])
}

/** Answer the viewer's lookups for the pictures beside the model, and no others. */
async function serveFolder(page: Page, pictures: Record<string, Buffer>) {
	const names = Object.keys(pictures)
	await page.route('**/apps/threedviewer/api/files/list*', (route) => route.fulfill({
		status: 200, contentType: 'application/json', body: JSON.stringify({ files: names.map((name, at) => ({ id: 9500 + at, name })), folders: [] }),
	}))
	await page.route('**/apps/threedviewer/api/files/find*', (route) => {
		const at = names.indexOf((new URL(route.request().url()).searchParams.get('path') ?? '').split('/').pop() ?? '')
		return route.fulfill(at === -1
			? { status: 404, contentType: 'application/json', body: '{}' }
			: { status: 200, contentType: 'application/json', body: JSON.stringify({ id: 9500 + at }) })
	})
	for (const [at, name] of names.entries()) {
		await page.route(`**/apps/threedviewer/api/file/${9500 + at}`, (route) => route.fulfill({ status: 200, contentType: 'image/png', body: pictures[name] }))
	}
}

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
	await serveFolder(page, {})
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

test('a part whose normal map is missing is lit as one without', async ({ page }) => {
	await serveFolder(page, {})
	const body = texturedFbx([{ name: 'body', color: RED, textures: { NormalMap: 'normal.png' } }])
	await openViewer(page, server.url, { id: 9411, name: 'body.fbx', body }, { user: 'alice', openPanel: false })

	await expect.poll(async () => (await parts(page)).body.pixel[0]).toBeGreaterThan(90)
	const { body: part } = await parts(page)
	expect(part.pixel[0]).toBeGreaterThan(part.pixel[1] * 2)
})

test('a part with a smaller picture than the rest is as solid as they are', async ({ page }) => {
	await serveFolder(page, { 'body.png': png(2048, [200, 40, 40]), 'eye.png': png(512, [40, 40, 200]) })
	const body = texturedFbx([
		{ name: 'body', color: GREY, textures: { DiffuseColor: 'body.png' } },
		{ name: 'eye', color: GREY, textures: { DiffuseColor: 'eye.png' } },
	])
	await openViewer(page, server.url, { id: 9412, name: 'figure.fbx', body }, { user: 'alice', openPanel: false })

	await expect.poll(async () => Object.values(await parts(page)).map(({ picture }) => picture)).toEqual([2048, 512])
	const { body: large, eye: small } = await parts(page)
	expect(large).toMatchObject({ opacity: 1, transparent: false })
	expect(small).toMatchObject({ opacity: 1, transparent: false })
	expect(small.pixel[2]).toBeGreaterThan(small.pixel[0] * 2)
})
