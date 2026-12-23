/**
 * Going back to the app's file browser leaves nothing of the viewer running: a model still
 * loading is no longer downloaded, and no animation loop, listener on the page or model
 * stays behind. Each left-over used to add up until the page was reloaded.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const OBJ = 'o tri\nv 0 0 0\nv 10 0 0\nv 0 10 0\nf 1 2 3\n'

/** Counts the animation frames asked for, and the page-wide listeners now in place. */
async function watchPage(page: Page) {
	await page.addInitScript(() => {
		const w = window as any
		w.__frames = 0
		const ask = window.requestAnimationFrame.bind(window)
		window.requestAnimationFrame = (callback) => ask((time) => { w.__frames++; callback(time) })
		w.__listening = {}
		for (const target of [document, window] as EventTarget[]) {
			const add = target.addEventListener.bind(target)
			const remove = target.removeEventListener.bind(target)
			const kept = new Map<string, Set<unknown>>()
			const count = (type: string) => { w.__listening[type] = kept.get(type)!.size }
			target.addEventListener = (type: string, listener: any, options?: any) => {
				const listeners = kept.get(type) ?? kept.set(type, new Set()).get(type)!
				listeners.add(listener)
				options?.signal?.addEventListener('abort', () => { listeners.delete(listener); count(type) })
				count(type)
				add(type, listener, options)
			}
			target.removeEventListener = (type: string, listener: any, options?: any) => {
				kept.get(type)?.delete(listener)
				if (kept.has(type)) count(type)
				remove(type, listener, options)
			}
		}
	})
}

/** Frames asked for in the next second: about 60 for each loop still running. */
const framesInASecond = (page: Page) => page.evaluate(async () => {
	const before = (window as any).__frames
	await new Promise((resolve) => setTimeout(resolve, 1000))
	return (window as any).__frames - before
})

const app = 'window.__THREEDVIEWER_APP.$.subTree.component.proxy'
const toFileBrowser = async (page: Page) => {
	await page.evaluate(`${app}.showFileBrowser = true`)
	await expect(page.locator('#viewer-wrapper')).toHaveCount(0)
}

for (const [name, body] of [['cube.stl', stlCube(10)], ['tri.obj', OBJ]]) {
	test(`leaving while ${name} downloads stops the download, and starts nothing`, async ({ page }) => {
		await watchPage(page)
		let release = () => {}
		const gate = new Promise<void>((resolve) => { release = resolve })
		const requested = page.waitForRequest(/\/api\/file\/8301/)
		const stopped = page.waitForEvent('requestfailed', { predicate: (request) => /\/api\/file\/8301/.test(request.url()), timeout: 10000 })
		const { errors } = await openViewer(page, server.url, { id: 8301, name, body }, { user: 'alice', loads: false, fileGate: gate })
		await requested

		await toFileBrowser(page)
		await stopped
		release()

		await expect.poll(() => framesInASecond(page), { timeout: 15000 }).toBeLessThan(5)
		await expect(page.locator('.toast')).toHaveCount(0)
		expect(errors).toEqual([])
	})
}

const TEXTURES = Array.from({ length: 12 }, (_, i) => `t${i}.png`)
const TEXTURED: [string, string, string][] = [
	// The textures are known once the material is in; the glTF names them all itself
	['chair.obj', `mtllib chair.mtl\n${OBJ}`, 'chair.mtl'],
	['chair.gltf', JSON.stringify({ asset: { version: '2.0' }, images: TEXTURES.map((uri) => ({ uri })) }), 't11.png'],
]
const MTL = TEXTURES.map((name) => `newmtl ${name}\nmap_Kd ${name}`).join('\n')

/** Answers for the files a model names only once `gate` resolves, keeping each one asked for. */
async function holdCompanions(page: Page, gate: Promise<void>) {
	const names = ['chair.mtl', ...TEXTURES]
	const asked: string[] = []
	const stopped: string[] = []
	const nameIn = (url: string) => names.find((name, i) => url.endsWith(`/api/file/${8400 + i}`) || url.endsWith(`/dep/${name}`))
	page.on('request', (request) => { const name = nameIn(request.url()); if (name) asked.push(name) })
	page.on('requestfailed', (request) => { const name = nameIn(request.url()); if (name) stopped.push(name) })
	await page.route(/\/api\/files\/find/, (route) => {
		const name = new URL(route.request().url()).searchParams.get('path')!.split('/').pop()!
		return route.fulfill(names.includes(name) ? { json: { id: 8400 + names.indexOf(name) } } : { status: 404, json: {} })
	})
	await page.route(/\/api\/files\/list/, (route) => route.fulfill({ json: { files: names.map((name, i) => ({ id: 8400 + i, name })), folders: [] } }))
	await page.route((url) => nameIn(url.href) !== undefined, async (route) => {
		await gate
		await route.fulfill({ status: 200, contentType: 'application/octet-stream', body: nameIn(route.request().url()) === 'chair.mtl' ? MTL : 'png' }).catch(() => {})
	})
	return { asked, stopped }
}

for (const [name, body, last] of TEXTURED) {
	test(`leaving while the files ${name} names download stops them, and asks for no more`, async ({ page }) => {
		let release = () => {}
		const gate = new Promise<void>((resolve) => { release = resolve })
		const { asked, stopped } = await holdCompanions(page, gate)
		const { errors } = await openViewer(page, server.url, { id: 8304, name, body }, { user: 'alice', loads: false })
		await expect.poll(() => asked).toContain(last)
		const before = [...asked]

		await toFileBrowser(page)
		await expect.poll(() => [...stopped].sort()).toEqual([...before].sort())
		release()
		await page.waitForTimeout(1500)

		expect(asked).toEqual(before)
		await expect(page.locator('.toast')).toHaveCount(0)
		expect(errors).toEqual([])
	})
}

test('closing the light viewer while the files an OBJ names download stops them', async ({ page }) => {
	let release = () => {}
	const gate = new Promise<void>((resolve) => { release = resolve })
	const { asked, stopped } = await holdCompanions(page, gate)
	const [name, body, last] = TEXTURED[0]
	const { errors } = await openViewer(page, server.url, { id: 8305, name, body }, { user: null, publicToken: 'leaving', lite: true, loads: false })
	await expect.poll(() => asked).toContain(last)

	await page.evaluate(() => (document.querySelector('#threedviewer-public') as any).__vue_app__.unmount())
	await expect.poll(() => stopped).toEqual([last])
	release()
	await page.waitForTimeout(1500)

	expect(asked).toEqual([last])
	expect(errors).toEqual([])
})

test('leaving while the viewer gets ready starts nothing', async ({ page }) => {
	await watchPage(page)
	const { errors } = await openViewer(page, server.url, { id: 8302, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', loads: false })
	await page.waitForSelector('#viewer-wrapper', { state: 'attached' })
	await toFileBrowser(page)
	await page.waitForTimeout(2000)
	expect(await framesInASecond(page)).toBeLessThan(5)
	expect(errors).toEqual([])
})

test('opening and leaving models keeps no listener and no model', async ({ page }) => {
	await watchPage(page)
	const { errors } = await openViewer(page, server.url, { id: 8303, name: 'cube.stl', body: stlCube(10) }, { user: 'alice', openPanel: false })
	const models: string[] = []
	const listening: object[] = []
	for (let turn = 0; turn < 4; turn++) {
		await page.evaluate((key) => {
			const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
			;(window as any)[key] = new WeakRef(viewer.modelRoot)
		}, `__model${turn}`)
		models.push(`__model${turn}`)
		await toFileBrowser(page)
		listening.push(await page.evaluate(() => {
			const { mousemove, mouseup, touchmove, touchend, resize } = (window as any).__listening
			return { mousemove, mouseup, touchmove, touchend, resize }
		}))
		if (turn < 3) {
			await page.evaluate(() => {
				(window as any).__LOAD_COMPLETE = false
				;(window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 8303, name: 'cube.stl' })
			})
			await page.waitForFunction(() => (window as any).__LOAD_COMPLETE === true, null, { timeout: 30000 })
		}
	}
	expect(listening[3]).toEqual(listening[0])
	expect(await framesInASecond(page)).toBeLessThan(5)

	// All but the last: Vue may keep the component it just unmounted until it renders again
	const cdp = await page.context().newCDPSession(page)
	await expect.poll(async () => {
		await cdp.send('HeapProfiler.collectGarbage')
		return page.evaluate((keys) => keys.filter((key) => (window as any)[key].deref()).length, models.slice(0, 3))
	}, { timeout: 15000 }).toBe(0)
	expect(errors).toEqual([])
})
