/**
 * A glTF file that comes in several looks (KHR_materials_variants): both viewers offer them,
 * a link and an embed carry the one chosen, and what the tools show stays on when it changes.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { startServer, openViewer, type Viewer, type ViewerModel } from './helpers/viewerServer'

const NAME = 'KHR_materials_variants'

/** A cube that is green, and red or blue in its two named variants, or in those of `names` */
function cube(id: number, names: (string | undefined)[], own = 0): ViewerModel {
	const corners = [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]
	const faces = [[0, 1, 2, 3], [5, 4, 7, 6], [1, 5, 6, 2], [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0]]
	const positions = new Float32Array(faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => corners[i])))
	const buffer = Buffer.from(positions.buffer)
	const colours = [[0, 0.8, 0], [0.8, 0, 0], [0, 0, 0.8]]
	const json = {
		asset: { version: '2.0' },
		extensionsUsed: [NAME],
		extensions: { [NAME]: { variants: names.map((name) => ({ name })) } },
		buffers: [{ byteLength: buffer.length, uri: `data:application/octet-stream;base64,${buffer.toString('base64')}` }],
		bufferViews: [{ buffer: 0, byteLength: buffer.length }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 36, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] }],
		materials: colours.map((colour) => ({ emissiveFactor: colour, pbrMetallicRoughness: { baseColorFactor: [...colour, 1], metallicFactor: 0 } })),
		meshes: [{
			primitives: [{
				attributes: { POSITION: 0 },
				material: own,
				extensions: { [NAME]: { mappings: [{ material: 1, variants: [0] }, { material: 2, variants: [1] }] } },
			}],
		}],
		nodes: [{ mesh: 0 }],
		scenes: [{ nodes: [0] }],
		scene: 0,
	}
	return { id, name: `cube-${id}.gltf`, body: JSON.stringify(json) }
}

const MODEL = cube(9601, ['Cherry', 'Ocean'])
const VISITOR: Viewer = { user: null, publicToken: 'variants', lite: true }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** The strongest colour in the middle of the picture, where the cube is */
const colour = (page: Page) => page.locator('.three-viewer > canvas, .threedviewer-canvas').first().evaluate((element) => {
	const copy = document.createElement('canvas')
	copy.width = copy.height = 1
	const context = copy.getContext('2d')!
	const { width, height } = element as HTMLCanvasElement
	context.drawImage(element as HTMLCanvasElement, width / 2, height / 2, 1, 1, 0, 0, 1, 1)
	const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
	const [first, second] = [['red', red], ['green', green], ['blue', blue]].sort((a, b) => (b[1] as number) - (a[1] as number)) as [string, number][]
	return first[1] > 60 && first[1] > second[1] * 1.5 ? first[0] : `${red} ${green} ${blue}`
})

const picker = (page: Page) => page.getByRole('combobox', { name: 'Variant' })
const linkOf = (address: string) => JSON.parse(Buffer.from(new URL(address).searchParams.get('view')!.slice(2), 'base64url').toString())
const link = (view: object) => `view=1.${Buffer.from(JSON.stringify({ c: { p: [4, 3, 5], t: [0, 0, 0], z: 1, o: 0 }, ...view })).toString('base64url')}`

test('the full viewer offers the variants, and shows the one chosen', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice' })

	await expect(picker(page).locator('option')).toHaveText(['Original', 'Cherry', 'Ocean'])
	await expect.poll(() => colour(page)).toBe('green')

	await picker(page).selectOption('Cherry')
	await expect.poll(() => colour(page)).toBe('red')
	await picker(page).selectOption('Ocean')
	await expect.poll(() => colour(page)).toBe('blue')
	await picker(page).selectOption('Original')
	await expect.poll(() => colour(page)).toBe('green')
	expect(errors).toEqual([])
})

test('the light viewer offers them too, and its link carries the one chosen', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	const { errors } = await openViewer(page, server.url, MODEL, VISITOR)

	await expect.poll(() => colour(page)).toBe('green')
	await picker(page).selectOption('Ocean')
	await expect.poll(() => colour(page)).toBe('blue')

	await page.getByRole('button', { name: 'Copy link to this view' }).click()
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('view=')
	expect(linkOf(await page.evaluate(() => navigator.clipboard.readText())).m).toBe(1)
	expect(errors).toEqual([])
})

for (const [where, viewer] of [
	['the full viewer', { user: 'alice' }],
	['a public link', VISITOR],
	['an embed', { user: null, publicToken: 'variants', embed: { shareUrl: 'https://cloud.example/s/variants', downloadUrl: null } }],
] as [string, Viewer][]) {
	test(`a link opens in its variant: ${where}`, async ({ page }) => {
		await openViewer(page, server.url, MODEL, { ...viewer, query: link({ m: 0 }) })

		await expect.poll(() => colour(page)).toBe('red')
		await expect(picker(page)).toHaveValue('0')
	})
}

test('a public link copied in the full viewer carries the variant', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	const share = { id: '21', share_type: 3, token: 'tok21', url: 'https://cloud.test/s/tok21', label: 'Client', stime: 1761600000, expiration: null, password: null, hide_download: 0, permissions: 1 }
	await page.route('**/ocs/v2.php/apps/files_sharing/api/v1/shares*', (route) => route.fulfill({
		status: 200, contentType: 'application/json', body: JSON.stringify({ ocs: { meta: { status: 'ok' }, data: [share] } }),
	}))
	await openViewer(page, server.url, MODEL, { user: 'alice' })
	await picker(page).selectOption('Ocean')

	await page.locator('.slide-out-panel').getByRole('button', { name: /^Copy public link to this view/ }).click()
	const copied = await page.evaluate(() => navigator.clipboard.readText())
	expect(copied).toContain('https://cloud.test/s/tok21')
	// The camera, the variant, and whether edges are drawn, which a public page shows too
	expect(Object.keys(linkOf(copied)).sort()).toEqual(['b', 'c', 'm'])
	expect(linkOf(copied).b).toBe(0)
	expect(linkOf(copied).m).toBe(1)
})

test('an export is of the variant showing, without the others', async ({ page }) => {
	await openViewer(page, server.url, MODEL, { user: 'alice' })
	await picker(page).selectOption('Cherry')

	const download = page.waitForEvent('download')
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onExportModel('glb'))
	const bytes = fs.readFileSync(await (await download).path())
	const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString())
	expect(json.materials.map((material: any) => material.emissiveFactor.map((value: number) => +value.toFixed(2)))).toEqual([[0.8, 0, 0]])
	expect(JSON.stringify(json)).not.toContain(NAME)
})

for (const [where, viewer] of [['full', { user: 'alice' }], ['light', VISITOR]] as [string, Viewer][]) {
	test(`View in AR opens the variant showing, not one made before it, in the ${where} viewer`, async ({ page }) => {
		// An iPhone whose Safari no longer counts the tap once the file is made, so the file waits for another
		await page.addInitScript(() => {
			const supports = DOMTokenList.prototype.supports
			DOMTokenList.prototype.supports = function (token: string) { return token === 'ar' || supports.call(this, token) }
			const shared = window as any
			shared.__tapCounts = false
			Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { get isActive() { return shared.__tapCounts } } })
			document.addEventListener('click', async (event) => {
				const anchor = event.target instanceof Element ? event.target.closest('a[rel~="ar"]') : null
				if (!anchor) return
				event.preventDefault()
				const body = await (await fetch(anchor.getAttribute('href')!.split('#')[0])).arrayBuffer()
				shared.__arFile = Array.from(new Uint8Array(body))
			}, true)
		})
		await openViewer(page, server.url, MODEL, viewer)
		// The full viewer has the button in the panel's Export section, which starts closed
		if (where === 'full') await page.locator('.slide-out-panel .section-header[aria-controls="panel-section-export"]').click()
		const button = page.locator(where === 'full' ? '.slide-out-panel' : '.viewer-bottom-actions').getByRole('button', { name: /(View|Open) in AR/ })

		await picker(page).selectOption('Cherry')
		await button.click()
		await expect(button).toContainText('Open in AR')
		await picker(page).selectOption('Ocean')
		await expect(button).toContainText('View in AR')

		await page.evaluate(() => { (window as any).__tapCounts = true })
		await button.click()
		await expect.poll(() => page.evaluate(() => (window as any).__arFile?.length ?? 0)).toBeGreaterThan(0)
		const bytes: number[] = await page.evaluate(() => (window as any).__arFile)
		const text = Object.values(unzipSync(Uint8Array.from(bytes))).map((file) => strFromU8(file as Uint8Array)).join('\n')
		const glow = text.match(/emissiveColor = \(([^)]+)\)/)![1].split(',').map(Number)
		expect(glow.map((value) => value > 0.1)).toEqual([false, false, true])
	})
}

test('a link to a variant the file no longer has opens in the file\'s own look', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice', query: link({ m: 7 }) })

	await expect.poll(() => colour(page)).toBe('green')
	await expect(picker(page)).toHaveValue('')
	expect(errors).toEqual([])
})

test('a look of the file\'s own that is one of the variants is offered once, under its name', async ({ page }) => {
	await openViewer(page, server.url, cube(9602, [undefined, 'Ocean'], 2), { user: 'alice' })

	await expect(picker(page).locator('option')).toHaveText(['Variant 1', 'Ocean'])
	await expect(picker(page)).toHaveValue('1')
})

test('Wireframe, a render mode and a cut stay on when the variant changes, and come off cleanly', async ({ page }) => {
	await openViewer(page, server.url, MODEL, { user: 'alice' })
	const materials = () => page.evaluate(() => {
		const { modelRoot } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const seen: any[] = []
		modelRoot.traverse((node: any) => { if (node.material) seen.push([node.material.type, node.material.wireframe, node.material.side, node.material.color.getHexString()]) })
		return seen[0]
	})
	const FRONT = 0
	const DOUBLE = 2
	const [, , , ownColour] = await materials()

	await page.getByRole('switch', { name: 'Wireframe' }).click()
	await page.getByRole('button', { name: 'Clay' }).click()
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.clippingPlane.toggle())
	await picker(page).selectOption('Cherry')

	const [type, wireframe, side, shownColour] = await materials()
	expect([type, wireframe, side]).toEqual(['MeshMatcapMaterial', true, DOUBLE])
	expect(shownColour).not.toBe(ownColour)

	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.clippingPlane.toggle())
	await page.getByRole('button', { name: 'Standard' }).click()
	await page.getByRole('switch', { name: 'Wireframe' }).click()
	expect(await materials()).toEqual(['MeshStandardMaterial', false, FRONT, shownColour])
	await picker(page).selectOption('Original')
	expect(await materials()).toEqual(['MeshStandardMaterial', false, FRONT, ownColour])
})

test('a file without variants has no picker', async ({ page }) => {
	const { body, ...rest } = cube(9603, [])
	const json = JSON.parse(body as string)
	delete json.extensions
	delete json.extensionsUsed
	await openViewer(page, server.url, { ...rest, body: JSON.stringify(json) }, { user: 'alice' })

	await expect(picker(page)).toHaveCount(0)
})
