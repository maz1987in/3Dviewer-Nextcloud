/**
 * "Save next to the model" for an export, through the whole app: the tools panel's Export
 * section, the viewer's export in the chosen format, and the WebDAV writes into the model's
 * folder, answered here as Nextcloud would. It is offered only to someone who may add files
 * to that folder, never replaces a file, and says what went wrong when the server refuses.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

const MODEL = { id: 7181, name: 'cube.stl', body: stlCube(10) }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

const panel = (page: Page) => page.locator('.slide-out-panel')
const saveButton = (page: Page) => panel(page).getByRole('button', { name: /next to the model$/ })

/** Open the model, and the panel's Export section. */
async function open(page: Page, viewer?: Parameters<typeof openViewer>[3], model: { id: number, name: string, body: string } = MODEL) {
	const result = await openViewer(page, server.url, model, viewer)
	const header = page.locator('.slide-out-panel .section-header[aria-controls="panel-section-export"]')
	if (await header.getAttribute('aria-expanded') !== 'true') {
		await header.click()
	}
	await expect(panel(page).locator('.export-btn')).toBeEnabled({ enabled: viewer?.canDownload !== false })
	return result
}

/** A one-response multistatus for the folder, with its permissions. */
const folderProps = (permissions: string) => `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
	<d:response><d:href>/remote.php/dav/files/alice/models/</d:href>
		<d:propstat><d:prop><oc:permissions>${permissions}</oc:permissions></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
	</d:response>
</d:multistatus>`

/** The folder's listing: itself and the model. */
const folderListing = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:">
	<d:response><d:href>/remote.php/dav/files/alice/models/</d:href><d:propstat><d:prop><d:displayname>models</d:displayname></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
	<d:response><d:href>/remote.php/dav/files/alice/models/cube.stl</d:href><d:propstat><d:prop><d:displayname>cube.stl</d:displayname></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>
</d:multistatus>`

/**
 * Answer the folder's WebDAV requests: PROPFIND Depth 0 with the permissions, Depth 1 with
 * the listing, and every PUT with `putStatus`, recording what was sent.
 */
async function mockFolder(page: Page, permissions: string, putStatus = 201) {
	const puts: { url: string, body: Buffer, ifNoneMatch?: string }[] = []
	await page.route('**/remote.php/dav/files/alice/**', async (route) => {
		const request = route.request()
		if (request.method() === 'PUT') {
			puts.push({ url: request.url(), body: request.postDataBuffer() ?? Buffer.alloc(0), ifNoneMatch: request.headers()['if-none-match'] })
			await route.fulfill({ status: putStatus })
			return
		}
		const depth = request.headers().depth
		await route.fulfill({ status: 207, contentType: 'application/xml', body: depth === '0' ? folderProps(permissions) : folderListing })
	})
	return puts
}

test('saves the chosen format next to the model, under a name the folder does not have, and downloads nothing', async ({ page }) => {
	const puts = await mockFolder(page, 'RGDNVCK')
	const downloads: string[] = []
	page.on('download', (download) => downloads.push(download.suggestedFilename()))
	const { errors } = await open(page)

	await expect(saveButton(page)).toHaveText('Save GLB next to the model')
	await panel(page).getByLabel('Export model format').selectOption('stl')
	await expect(saveButton(page)).toHaveText('Save STL next to the model')
	await saveButton(page).click()

	await expect.poll(() => puts.length).toBe(1)
	// cube.stl is there: the copy is "cube (2).stl", and never replaces a file made meanwhile
	expect(puts[0].url).toMatch(/\/remote\.php\/dav\/files\/alice\/models\/cube%20\(2\)\.stl$/)
	expect(puts[0].ifNoneMatch).toBe('*')
	// A binary STL of the cube: an 80-byte header, a count of 12 triangles, 50 bytes each
	expect(puts[0].body.length).toBe(84 + 12 * 50)
	expect(puts[0].body.readUInt32LE(80)).toBe(12)
	await expect(page.getByText('Saved cube (2).stl next to the model')).toBeVisible()
	await expect(saveButton(page)).not.toHaveAttribute('aria-disabled', 'true')
	expect(downloads).toEqual([])
	expect(errors).toEqual([])
})

test('Export still downloads, and writes nothing into the folder', async ({ page }) => {
	const puts = await mockFolder(page, 'RGDNVCK')
	await open(page)
	await panel(page).getByLabel('Export model format').selectOption('stl')
	const download = page.waitForEvent('download')
	await panel(page).locator('.export-btn').click()
	expect((await download).suggestedFilename()).toBe('cube.stl')
	expect(puts).toEqual([])
})

test('a folder the user may not add files to has no save, only Export', async ({ page }) => {
	await mockFolder(page, 'SRG')
	await open(page)
	await expect(panel(page).locator('.export-btn')).toBeVisible()
	await expect(saveButton(page)).toHaveCount(0)
})

test('a public link has no save', async ({ page }) => {
	const puts = await mockFolder(page, 'RGDNVCK')
	await open(page, { user: null, publicToken: 'exportsave' })
	await expect(saveButton(page)).toHaveCount(0)
	expect(puts).toEqual([])
})

test('a full Nextcloud says so, and the button works again', async ({ page }) => {
	const puts = await mockFolder(page, 'RGDNVCK', 507)
	await open(page)
	await saveButton(page).click()
	await expect.poll(() => puts.length).toBe(1)
	await expect(page.getByText('There isn\'t enough space in your Nextcloud to save it. Download it instead.')).toBeVisible()
	await expect(saveButton(page)).not.toHaveAttribute('aria-disabled', 'true')
})

/** A column-major 4×4 product, a·b */
function multiply(a: number[], b: number[]): number[] {
	const out = new Array(16).fill(0)
	for (let column = 0; column < 4; column++) {
		for (let row = 0; row < 4; row++) {
			for (let k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k]
		}
	}
	return out
}

/** A node's local matrix, from its `matrix` or its scale and translation (none here rotate) */
function localMatrix(node: any): number[] {
	if (node.matrix) return node.matrix
	const [sx, sy, sz] = node.scale ?? [1, 1, 1]
	const [tx, ty, tz] = node.translation ?? [0, 0, 0]
	return [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, tx, ty, tz, 1]
}

/** How wide a GLB's model is along x, in the file's metres, as a glTF reader places it */
function glbWidth(glb: Buffer): number {
	const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'))
	let min = Infinity
	let max = -Infinity
	const visit = (index: number, parent: number[]) => {
		const node = json.nodes[index]
		const matrix = multiply(parent, localMatrix(node))
		if (node.mesh !== undefined) {
			for (const primitive of json.meshes[node.mesh].primitives) {
				const accessor = json.accessors[primitive.attributes.POSITION]
				for (const x of [accessor.min[0], accessor.max[0]]) {
					// Scale and translation only: x maps to x
					const placed = matrix[0] * x + matrix[12]
					min = Math.min(min, placed)
					max = Math.max(max, placed)
				}
			}
		}
		for (const child of node.children ?? []) visit(child, matrix)
	}
	for (const index of json.scenes[json.scene ?? 0].nodes) visit(index, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
	return max - min
}

// A glTF triangle 10 units across: glTF is metres by specification
const GLTF = {
	id: 7182,
	name: 'triangle.gltf',
	body: JSON.stringify({
		asset: { version: '2.0' },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
		buffers: [{ byteLength: 36, uri: 'data:application/octet-stream;base64,' + Buffer.from(new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]).buffer).toString('base64') }],
		bufferViews: [{ buffer: 0, byteLength: 36 }],
		accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [10, 10, 0] }],
	}),
}

/** Save the model as a GLB next to it, and give back how wide the GLB's model is */
async function savedGlbWidth(page: Page, viewer: Parameters<typeof openViewer>[3], model?: { id: number, name: string, body: string }) {
	const puts = await mockFolder(page, 'RGDNVCK')
	const { errors } = await open(page, viewer, model)
	if (viewer?.unit) {
		// The unit saved for the file arrives after the model; save once it has
		await page.waitForFunction((unit) => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.fileUnitChosen === unit, viewer.unit)
	}
	await expect(saveButton(page)).toHaveText('Save GLB next to the model')
	await saveButton(page).click()
	await expect.poll(() => puts.length).toBe(1)
	expect(errors).toEqual([])
	return glbWidth(puts[0].body)
}

test('a GLB is in metres, as glTF is: a cube whose unit is the inch, 10 across, is 0.254', async ({ page }) => {
	expect(await savedGlbWidth(page, { user: 'alice', unit: 'in' })).toBeCloseTo(0.254, 6)
})

test('a GLB of a glTF keeps its metres: a triangle 10 across stays 10', async ({ page }) => {
	expect(await savedGlbWidth(page, { user: 'alice' }, GLTF)).toBeCloseTo(10, 6)
})

test('a model shared without download is shown, and exports nothing and says why', async ({ page }) => {
	const puts = await mockFolder(page, 'RGDNVCK')
	const downloads: string[] = []
	page.on('download', (download) => downloads.push(download.suggestedFilename()))
	const { errors } = await open(page, { user: 'alice', canDownload: false })

	const reason = 'Whoever shared this model with you turned downloading off, so it can\'t be exported, saved or sent to a slicer.'
	await expect(panel(page).getByText(reason)).toBeVisible()
	const slicer = panel(page).getByRole('button', { name: 'Send to Slicer' })
	for (const button of [panel(page).locator('.export-btn'), saveButton(page), slicer]) {
		await expect(button).toHaveAttribute('aria-disabled', 'true')
		await expect(button).toHaveAccessibleDescription(reason)
		await button.dispatchEvent('click')
	}
	await page.waitForTimeout(500)

	expect(downloads).toEqual([])
	expect(puts).toEqual([])
	await expect(page.getByRole('dialog')).toHaveCount(0)
	// What it looks like may still be saved
	await expect(panel(page).getByRole('button', { name: /^Screenshot/ })).toBeEnabled()
	expect(errors).toEqual([])
})
