/**
 * Comparing the open model with another file, through the real file picker: which files it
 * lists, two files laid beside each other whatever their coordinates and units, and what is
 * said when the file cannot be opened.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/**
 * A box as an ASCII STL.
 * @param min - its lowest corner
 * @param size - along each axis
 */
function stlBox(min: number[], size: number[]): string {
	const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
		.map((c) => c.map((k, axis) => min[axis] + k * size[axis]))
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	return ['solid box', ...quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]).map((triangle) => [
		'facet normal 0 0 0', 'outer loop', ...triangle.map((i) => `vertex ${corners[i].join(' ')}`), 'endloop', 'endfacet',
	].join('\n')), 'endsolid box'].join('\n')
}

/**
 * A box from the origin as a glTF, its size in metres as glTF has it.
 * @param size - along each axis, in metres
 */
function gltfBox(size: number[]): string {
	const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((c) => c.map((k, axis) => k * size[axis]))
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	const vertices = quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]).flatMap((i) => corners[i])
	const bytes = Buffer.from(new Float32Array(vertices).buffer)
	return JSON.stringify({
		asset: { version: '2.0' },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
		accessors: [{ bufferView: 0, componentType: 5126, count: vertices.length / 3, type: 'VEC3', min: [0, 0, 0], max: size }],
		bufferViews: [{ buffer: 0, byteLength: bytes.length }],
		buffers: [{ byteLength: bytes.length, uri: `data:application/octet-stream;base64,${bytes.toString('base64')}` }],
	})
}

type Listed = { name: string, id: number, body?: string, status?: number, hold?: Promise<void> }

/**
 * Answer the picker's listing of the user's files with these, and their downloads.
 * @param page - the page
 * @param files - what the folder holds
 */
async function mockFiles(page: Page, files: Listed[]) {
	const entry = (href: string, props: string) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
	const folder = entry('/remote.php/dav/files/alice/', '<d:resourcetype><d:collection/></d:resourcetype><d:displayname>alice</d:displayname><oc:fileid>1</oc:fileid><oc:permissions>RGDNVCK</oc:permissions><oc:size>1</oc:size><oc:owner-id>alice</oc:owner-id>')
	const listing = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">${folder}${files.map((file) => entry(
		`/remote.php/dav/files/alice/${encodeURIComponent(file.name)}`,
		// The type a server gives a file uploaded before it learned the app's
		`<d:resourcetype/><d:getcontenttype>application/octet-stream</d:getcontenttype><d:getcontentlength>10</d:getcontentlength><d:getlastmodified>Thu, 24 Dec 2026 10:00:00 GMT</d:getlastmodified><d:getetag>"${file.id}"</d:getetag><d:displayname>${file.name}</d:displayname><oc:fileid>${file.id}</oc:fileid><oc:permissions>RGDNVW</oc:permissions><oc:size>10</oc:size><oc:owner-id>alice</oc:owner-id>`,
	)).join('')}</d:multistatus>`
	await page.route('**/remote.php/dav/files/**', (route) => route.request().method() === 'PROPFIND'
		? route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: listing })
		: route.fulfill({ status: 404, body: '' }))
	await page.route('**/apps/threedviewer/api/files/find**', (route) => {
		const found = files.find((file) => file.name === new URL(route.request().url()).searchParams.get('path'))
		return route.fulfill({ status: found ? 200 : 404, contentType: 'application/json', body: JSON.stringify(found ? { id: found.id, name: found.name } : {}) })
	})
	for (const file of files) {
		await page.route(`**/apps/threedviewer/api/file/${file.id}`, async (route) => {
			await file.hold
			await route.fulfill({ status: file.status ?? 200, contentType: 'application/octet-stream', body: file.body ?? '' }).catch(() => {})
		})
	}
}

const comparisonButton = (page: Page) => page.locator('.slide-out-panel').getByRole('button', { name: /^Comparison/ })

/** Press Comparison and pick a file by its name. */
async function pick(page: Page, name: string) {
	await comparisonButton(page).click()
	const picker = page.getByRole('dialog', { name: 'Select 3D Model to Compare' })
	await picker.getByRole('row').filter({ hasText: name.split('.')[0] }).click()
	await picker.getByRole('button', { name: 'Select', exact: true }).click()
	await expect(picker).toBeHidden()
}

/** The middle and the size of each model in the world, the open one first. */
const placed = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const wrapper = viewer.scene.children.find((child: any) => child.userData?.comparisonWrapper)
	return [viewer.modelRoot, wrapper].map((root: any) => {
		const min = [Infinity, Infinity, Infinity]
		const max = [-Infinity, -Infinity, -Infinity]
		const v = root.position.clone()
		root.updateMatrixWorld(true)
		root.traverse((child: any) => {
			const position = child.isMesh && child.geometry.attributes.position
			for (let i = 0; position && i < position.count; i++) {
				v.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld).toArray().forEach((value: number, axis: number) => {
					min[axis] = Math.min(min[axis], value)
					max[axis] = Math.max(max[axis], value)
				})
			}
		})
		const tenth = (value: number) => Math.round(value * 10) / 10 + 0
		return { middle: min.map((value, axis) => tenth((value + max[axis]) / 2)), size: min.map((value, axis) => tenth(max[axis] - value)) }
	})
})

test('the picker lists 3MF, STEP and the other formats, and nothing that cannot be compared', async ({ page }) => {
	const names = ['part.3mf', 'part.step', 'house.ifc', 'lid.3dm', 'lid.off', 'other.stl', 'scan.laz', 'garden.splat', 'notes.txt', 'design.scad']
	await mockFiles(page, names.map((name, i) => ({ name, id: 7000 + i })))
	await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([0, 0, 0], [60, 40, 20]) })

	await comparisonButton(page).click()

	const rows = page.getByRole('dialog', { name: 'Select 3D Model to Compare' }).getByRole('row')
	await expect(rows.filter({ hasText: 'other' })).toBeVisible()
	const shown = (await rows.allInnerTexts()).map((text) => text.replace(/\s+/g, '')).join(' ')
	for (const name of names.slice(0, 7)) {
		expect(shown).toContain(name)
	}
	for (const name of names.slice(7)) {
		expect(shown).not.toContain(name)
	}
})

test('two files with their own coordinates and units stand side by side at their true sizes', async ({ page }) => {
	await mockFiles(page, [
		{ name: 'far.stl', id: 7101, body: stlBox([5000, 300, -80], [60, 40, 20]) },
		{ name: 'metres.gltf', id: 7102, body: gltfBox([0.06, 0.02, 0.04]) },
	])
	const { errors } = await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([460, 280, 50], [60, 40, 20]) })
	// An STL's Z is up, so it is 20 mm high here
	const beside = [{ middle: [-45, 10, 0], size: [60, 20, 40] }, { middle: [45, 10, 0], size: [60, 20, 40] }]

	await pick(page, 'far.stl')
	await expect(page.locator('.diff-table')).toBeVisible()
	expect(await placed(page)).toEqual(beside)
	await page.getByRole('button', { name: 'Fit Both' }).click()
	expect(await placed(page)).toEqual(beside)

	await comparisonButton(page).click()
	await expect(page.locator('.diff-table')).toBeHidden()
	await pick(page, 'metres.gltf')
	await expect(page.locator('.diff-table')).toBeVisible()
	expect(await placed(page)).toEqual(beside)
	await expect(page.locator('.diff-table tbody tr').last()).toContainText('74.83')
	expect(errors).toEqual([])
})

/** Whether each model, the open one first, is on the screen and inside the camera's clipping range. */
const drawn = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const wrapper = viewer.scene.children.find((child: any) => child.userData?.comparisonWrapper)
	const camera = viewer.camera.camera.value ?? viewer.camera.camera
	camera.updateMatrixWorld()
	return [viewer.modelRoot, wrapper].map((root: any) => {
		root.updateMatrixWorld(true)
		let every = true
		root.traverse((child: any) => {
			const position = child.isMesh && child.geometry.attributes.position
			for (let i = 0; position && i < position.count; i++) {
				const at = root.position.clone().fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld).project(camera)
				every &&= [at.x, at.y, at.z].every((value) => value >= -1 && value <= 1)
			}
		})
		return every
	})
})

/** The camera's clipping range. */
const clipping = (page: Page) => page.evaluate(() => {
	const { near, far } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.camera.camera.value
	return [near, far]
})

test('a file far larger than the open one is in view with it, and leaving puts the clipping range back', async ({ page }) => {
	await mockFiles(page, [
		{ name: 'house.gltf', id: 7401, body: gltfBox([12, 3, 8]) },
		{ name: 'numbers.gltf', id: 7402, body: gltfBox([60, 20, 40]) },
	])
	const { errors } = await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([0, 0, 0], [60, 40, 20]) })
	const before = await clipping(page)

	await pick(page, 'house.gltf')
	await expect(page.locator('.diff-table')).toBeVisible()
	await expect.poll(() => drawn(page)).toEqual([true, true])
	expect((await placed(page))[1].size).toEqual([12000, 3000, 8000])

	await comparisonButton(page).click()
	await expect(page.locator('.diff-table')).toBeHidden()
	expect(await clipping(page)).toEqual(before)

	// Millimetres written where glTF has metres: a thousand times too large, and shown by its numbers
	await pick(page, 'numbers.gltf')
	await expect(page.locator('.diff-table')).toBeVisible()
	await expect.poll(() => drawn(page)).toEqual([true, true])
	expect((await placed(page))[1].size).toEqual([60, 20, 40])
	await expect(page.locator('.diff-table')).toContainText('60000.00')
	expect(errors).toEqual([])
})

test('two files are in view together without perspective too', async ({ page }) => {
	await mockFiles(page, [{ name: 'other.stl', id: 7501, body: stlBox([0, 0, 0], [60, 40, 20]) }])
	await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([0, 0, 0], [60, 40, 20]) })
	await page.locator('.slide-out-panel').getByRole('button', { name: 'Perspective' }).click()

	await pick(page, 'other.stl')

	await expect(page.locator('.diff-table')).toBeVisible()
	await expect.poll(() => drawn(page)).toEqual([true, true])
})

test('a file that cannot be opened is named, with the reason when there is one, and Compare is left', async ({ page }) => {
	await mockFiles(page, [{ name: 'broken.stl', id: 7201, status: 500 }, { name: 'secret.stl', id: 7202, status: 403 }])
	await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([0, 0, 0], [60, 40, 20]) })

	await pick(page, 'broken.stl')
	await expect(page.locator('.toast.error').filter({ hasText: 'Couldn\'t open broken.stl to compare' })).toBeVisible()
	await expect(comparisonButton(page)).toBeEnabled()

	await pick(page, 'secret.stl')
	const toast = page.locator('.toast.error').filter({ hasText: 'Couldn\'t open secret.stl to compare' })
	await expect(toast).toContainText('You do not have permission to access this file.')
	await expect(page.locator('.comparison-controls')).toHaveCount(0)
})

test('while a file loads, its name and a way out are shown; leaving says nothing', async ({ page }) => {
	let arrive = () => {}
	const hold = new Promise<void>((resolve) => { arrive = resolve })
	const slow = 'slow-to-arrive-part-of-an-assembly-with-a-long-name-revision-12.stl'
	await mockFiles(page, [{ name: slow, id: 7301, body: stlBox([0, 0, 0], [10, 10, 10]), hold }])
	await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([0, 0, 0], [60, 40, 20]) })

	await pick(page, slow)
	const loading = page.locator('.comparison-loading')
	await expect(loading).toContainText(slow)
	// A long name is shortened, not the way out
	const cancel = loading.getByRole('button', { name: 'Cancel' })
	expect(await cancel.evaluate((button) => button.scrollWidth - button.clientWidth)).toBe(0)
	await cancel.click()

	await expect(loading).toHaveCount(0)
	arrive()
	await page.waitForTimeout(300)
	await expect(page.locator('.toast.error').filter({ hasText: slow })).toHaveCount(0)
	await expect(page.locator('.comparison-controls')).toHaveCount(0)
})

/** How many models have their edges drawn (src/edges/modelEdges.js). */
const outlined = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	return viewer.scene.children.filter((child: any) => child.name === 'model-edges').length
})

test('with Edges on, the compared model has its edges too, but not as Overlay\'s ghost', async ({ page }) => {
	await mockFiles(page, [{ name: 'other.stl', id: 7801, body: stlBox([0, 0, 0], [50, 40, 20]) }])
	const { errors } = await openViewer(page, server.url, { id: 6001, name: 'plate.stl', body: stlBox([0, 0, 0], [60, 40, 20]) })
	await page.locator('.slide-out-panel').getByRole('switch', { name: 'Edges', exact: true }).click()
	await expect.poll(() => outlined(page)).toBe(1)

	await pick(page, 'other.stl')
	await expect(page.locator('.diff-table')).toBeVisible()
	await expect.poll(() => outlined(page)).toBe(2)
	// Laid on this one, the other file is shown as Overlay's ghost
	await page.getByRole('button', { name: 'Align' }).click()
	const overlay = page.getByRole('button', { name: 'Overlay' })
	// Working out the fit takes a CI machine most of 15 seconds
	await expect(overlay).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	await expect.poll(() => outlined(page)).toBe(1)
	await overlay.click()
	await expect.poll(() => outlined(page)).toBe(2)

	await comparisonButton(page).click()
	await expect.poll(() => outlined(page)).toBe(1)
	expect(errors).toEqual([])
})
