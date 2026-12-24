/**
 * Comparing the open model with an earlier version of its file, through the whole app:
 * the tools panel button, the version list Nextcloud's versions collection returns, the
 * comparison it loads, and the overlay. The unit suites cover the parsing and placement;
 * this covers that the panel, the app and the viewer are wired to them.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import * as THREE from 'three'
import { PROJECT_ROOT, startServer, openViewer, stlCube } from './helpers/viewerServer'

const MODEL = { id: 5151, name: 'cube.stl', body: stlCube(10) }
const fixture = (name: string) => fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/versions', name), 'utf8')

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/**
 * Answer the versions collection with a fixture, and every version with a 20 mm cube.
 * @param page - the page
 * @param listing - the PROPFIND body
 * @param body - what every version holds
 */
async function mockVersions(page: Page, listing: string, body: Buffer | string = stlCube(20)) {
	const seen = { propfind: 0, downloads: 0 }
	await page.route('**/remote.php/dav/versions/**', (route) => {
		const request = route.request()
		if (request.method() === 'PROPFIND') {
			seen.propfind++
			return route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: listing })
		}
		seen.downloads++
		return route.fulfill({ status: 200, contentType: 'application/octet-stream', body })
	})
	return seen
}

const versionButton = (page: Page) => page.getByRole('button', { name: 'Compare with earlier version' })

test('picking a version shows both models and labels the table', async ({ page }) => {
	const seen = await mockVersions(page, fixture('owner-two-versions.xml'))
	const { errors } = await openViewer(page, server.url, MODEL)

	await versionButton(page).click()
	const dialog = page.getByRole('dialog', { name: 'Earlier versions' })
	await expect(dialog).toBeVisible()
	const rows = dialog.locator('.version-row')
	await expect(rows).toHaveCount(2)
	await rows.first().click()

	await expect(dialog).toBeHidden()
	await expect(page.locator('.diff-label-orig')).toHaveText('This version')
	await expect(page.locator('.diff-label-comp')).not.toHaveText('')
	expect(seen.propfind).toBe(1)
	expect(seen.downloads).toBe(1)
	// The comparison is the version: a 20 mm cube against the open 10 mm one
	await expect(page.locator('.diff-table')).toContainText('20')
	expect(errors).toEqual([])
})

test('overlay toggles and reports its state', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()

	// Offered only once the two are laid out, so clicking it at once cannot race the layout
	const overlay = page.getByRole('button', { name: 'Overlay' })
	await expect(overlay).toHaveAttribute('aria-pressed', 'false')
	await overlay.click()
	await expect(overlay).toHaveAttribute('aria-pressed', 'true')
	await page.waitForTimeout(300)
	await expect(overlay).toHaveAttribute('aria-pressed', 'true')
	await overlay.click()
	await expect(overlay).toHaveAttribute('aria-pressed', 'false')
})

test('each button shows whether it is on: Overlay looks different, and a hidden model says so', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()

	const button = (name: string) => page.locator('.comparison-controls').getByRole('button', { name, exact: true })
	/** How a button looks with the pointer and the focus elsewhere, once its colours have settled */
	const look = async (name: string) => {
		await page.mouse.move(600, 600)
		await button(name).evaluate(async (el: HTMLElement) => {
			el.blur()
			await Promise.all(el.getAnimations().map((animation) => animation.finished.catch(() => null)))
		})
		return button(name).evaluate((el) => `${getComputedStyle(el).backgroundColor} ${getComputedStyle(el).borderColor}`)
	}
	await expect(button('Overlay')).toBeVisible()
	const off = await look('Overlay')
	await button('Overlay').click()
	expect(await look('Overlay')).not.toBe(off)
	await button('Overlay').click()
	expect(await look('Overlay')).toBe(off)

	for (const name of ['Original', 'Comparison']) {
		await expect(button(name)).toHaveAttribute('aria-pressed', 'true')
		const eye = await button(name).locator('path').getAttribute('d')
		const shown = await look(name)
		await button(name).click()
		await expect(button(name)).toHaveAttribute('aria-pressed', 'false')
		expect(await button(name).locator('path').getAttribute('d')).not.toBe(eye)
		expect(await look(name)).not.toBe(shown)
	}

	// Leaving with the open model hidden brings it back: nothing else on the page could
	const openModelDrawn = () => page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.modelRoot.visible)
	expect(await openModelDrawn()).toBe(false)
	await page.locator('.slide-out-panel').getByRole('button', { name: /^Comparison/ }).click()
	await expect(page.locator('.comparison-controls')).toHaveCount(0)
	expect(await openModelDrawn()).toBe(true)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await expect(button('Original')).toHaveAttribute('aria-pressed', 'true')
	await expect(button('Comparison')).toHaveAttribute('aria-pressed', 'true')
})

test('a file opened while the original is hidden is shown, and its button says so', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	const { errors } = await openViewer(page, server.url, MODEL)
	await page.route('**/apps/threedviewer/api/file/5153*', (route) => route.fulfill({ status: 200, contentType: 'application/octet-stream', body: stlCube(30) }))
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	const original = page.locator('.comparison-controls').getByRole('button', { name: 'Original', exact: true })
	await original.click()
	await expect(original).toHaveAttribute('aria-pressed', 'false')

	/** Whether the open model is drawn, once it is the 30 mm one */
	const drawn = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		return viewer.modelStats?.boundingBox.x === 30 ? viewer.modelRoot?.visible : null
	})
	await page.evaluate(() => (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.onSelectFile({ id: 5153, name: 'other.stl', path: 'other.stl' }))
	await expect.poll(drawn).toBe(true)
	await expect(original).toHaveAttribute('aria-pressed', 'true')
	await original.click()
	await expect(original).toHaveAttribute('aria-pressed', 'false')
	expect(await drawn()).toBe(false)
	expect(errors).toEqual([])
})

test('Fit Both with Overlay on keeps the overlay and only moves the camera', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	const overlay = page.getByRole('button', { name: 'Overlay' })
	await overlay.click()
	await expect(overlay).toHaveAttribute('aria-pressed', 'true')

	await page.getByRole('button', { name: 'Fit Both' }).click()
	await page.waitForTimeout(300)
	await expect(overlay).toHaveAttribute('aria-pressed', 'true')
})

test('leaving comparison takes the earlier version out of the scene', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL)
	const meshes = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		let count = 0
		viewer.scene.traverse((child: any) => { if (child.isMesh && !child.userData?.isHelper) count++ })
		return count
	})
	const before = await meshes()
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await page.getByRole('button', { name: 'Overlay' }).click()
	expect(await meshes()).toBeGreaterThan(before)

	await page.locator('.slide-out-panel').getByRole('button', { name: /^Comparison/ }).click()
	await expect.poll(meshes).toBe(before)
})

test('leaving comparison shows the open model again, where it was, with the camera on it', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	// A part whose coordinates are far from its file's origin, as one taken out of an assembly
	const far = stlBoxes([[[460, 280, 50], [540, 320, 70]]])
	const { errors } = await openViewer(page, server.url, { id: 5156, name: 'part.stl', body: far })
	const seen = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const round = (values: number[]) => values.map((value) => Math.round(value * 100) / 100)
		const model = viewer.modelRoot
		return {
			visible: model.visible,
			position: round(model.position.toArray()),
			camera: round(viewer.camera.camera.value.position.toArray()),
			target: round(viewer.camera.controls.value.target.toArray()),
		}
	})
	const before = await seen()

	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await expect.poll(async () => (await seen()).camera).not.toEqual(before.camera)
	await page.getByRole('button', { name: 'Original' }).click()
	expect((await seen()).visible).toBe(false)
	await page.locator('.slide-out-panel').getByRole('button', { name: /^Comparison/ }).click()

	await expect.poll(seen).toEqual(before)
	await page.waitForTimeout(300)
	expect(await seen()).toEqual(before)
	expect(errors).toEqual([])
})

test('a scan is compared with its earlier version by its points, and laid over it as a ghost of points', async ({ page }) => {
	const las = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/pointclouds/simple.las'))
	await mockVersions(page, fixture('owner-two-versions.xml'), las)
	const { errors } = await openViewer(page, server.url, { id: 5152, name: 'site.las', body: las })
	const comparisonPoints = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const found: any[] = []
		viewer.scene.traverse((child: any) => { if (child.isPoints && child !== viewer.modelRoot) found.push(child) })
		return found.map((points) => ({ type: points.material.type, vertexColors: points.material.vertexColors, opacity: points.material.opacity }))
	})

	await versionButton(page).click()
	await page.locator('.version-row').first().click()

	const table = page.locator('.diff-table')
	await expect(table).toContainText('Points')
	await expect(table).not.toContainText('Faces')
	await expect(table).not.toContainText('Vertices')
	// Two scans can be coloured by what changed
	await expect(page.getByRole('button', { name: 'Changes' })).toHaveCount(1)
	expect(await comparisonPoints()).toEqual([{ type: 'PointsMaterial', vertexColors: true, opacity: 1 }])

	const overlay = page.getByRole('button', { name: 'Overlay' })
	await overlay.click()
	await expect(overlay).toHaveAttribute('aria-pressed', 'true')
	expect(await comparisonPoints()).toEqual([{ type: 'PointsMaterial', vertexColors: false, opacity: 0.35 }])
	await overlay.click()
	await expect(overlay).toHaveAttribute('aria-pressed', 'false')
	expect(await comparisonPoints()).toEqual([{ type: 'PointsMaterial', vertexColors: true, opacity: 1 }])

	// Turned while compared: the scan compared turns too, and the two stand apart again
	const layout = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		let compared: any = null
		viewer.scene.traverse((child: any) => { if (child.isPoints && child !== viewer.modelRoot) compared = child })
		const box = (object: any) => {
			object.geometry.computeBoundingBox()
			return object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld)
		}
		const open = box(viewer.modelRoot)
		const other = box(compared)
		return { openUp: viewer.modelRoot.userData.tdvPointCloud.up, comparedUp: compared.userData.tdvPointCloud.up, apart: !open.intersectsBox(other) }
	})
	await expect.poll(layout).toMatchObject({ openUp: '+z', comparedUp: '+z', apart: true })
	await page.locator('#tdv-up').selectOption('+y')
	await expect.poll(layout).toMatchObject({ openUp: '+y', comparedUp: '+y', apart: true })
	// Laid out again after the turn, the scan compared is in the scene once
	expect(await page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		let found = 0
		viewer.scene.traverse((child: any) => { if (child.isPoints && child !== viewer.modelRoot) found++ })
		return found
	})).toBe(1)

	await page.locator('.slide-out-panel').getByRole('button', { name: /^Comparison/ }).click()
	await expect.poll(comparisonPoints).toEqual([])
	expect(errors).toEqual([])
})

/**
 * A LAS file with one point moved along x, by `metres`.
 *
 * @param {Buffer} las - The file
 * @param {number} index - The point
 * @param {number} metres - How far
 * @return {Buffer} A copy, changed
 */
function movePoint(las: Buffer, index: number, metres: number): Buffer {
	const copy = Buffer.from(las)
	const at = copy.readUInt32LE(96) + index * copy.readUInt16LE(105)
	const scale = copy.readDoubleLE(131)
	copy.writeInt32LE(copy.readInt32LE(at) + Math.round(metres / scale), at)
	// The header's x range takes the point in, as a writer would
	copy.writeDoubleLE(Math.max(copy.readDoubleLE(179), copy.readInt32LE(at) * scale), 179)
	copy.writeDoubleLE(Math.min(copy.readDoubleLE(187), copy.readInt32LE(at) * scale), 187)
	return copy
}

test('Changes colours the points added and removed between two scans, and takes the colours away again', async ({ page }) => {
	const las = fs.readFileSync(path.join(PROJECT_ROOT, 'tests/fixtures/pointclouds/simple.las'))
	// Since the earlier version, one point is gone from where it was, and one is new
	await mockVersions(page, fixture('owner-two-versions.xml'), movePoint(las, 0, 5000))
	const { errors } = await openViewer(page, server.url, { id: 5152, name: 'site.las', body: movePoint(las, 1, -5000) })
	const colours = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const group = viewer.scene.children.find((child: any) => child.name === 'tdv-scan-changes')
		return group ? group.children.map((points: any) => Array.from(points.geometry.getAttribute('change').array).map((value: any) => Math.sign(value))) : null
	})

	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	const changes = page.getByRole('button', { name: 'Changes' })
	await changes.click()

	const key = page.locator('.diff-changes')
	await expect(key).toContainText('Added, up to')
	await expect(key).toContainText('Removed, up to')
	await expect(changes).toHaveAttribute('aria-pressed', 'true')
	// One point added, one removed
	await expect.poll(colours).toEqual([[1], [-1]])
	// Drawn on the open scan, which stands beside the earlier one and is turned Z up
	const places = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const group = viewer.scene.children.find((child: any) => child.name === 'tdv-scan-changes')
		const scan = viewer.modelRoot.matrixWorld.toArray()
		return { turned: scan[6] !== 0, apart: group.matrixWorld.toArray().filter((value: number, i: number) => value !== scan[i]) }
	})
	await expect.poll(places).toEqual({ turned: true, apart: [] })

	await changes.click()
	await expect(changes).toHaveAttribute('aria-pressed', 'false')
	await expect.poll(colours).toBeNull()
	expect(errors).toEqual([])
})

test('no earlier versions shows the empty state', async ({ page }) => {
	await mockVersions(page, fixture('only-current.xml'))
	await openViewer(page, server.url, MODEL)

	await versionButton(page).click()
	const dialog = page.getByRole('dialog', { name: 'Earlier versions' })
	await expect(dialog).toContainText('No earlier versions')
	await dialog.getByRole('button', { name: 'Close' }).click()
	await expect(dialog).toBeHidden()
	// Cancelling leaves comparison mode, so the button is usable again
	await expect(versionButton(page)).toBeEnabled()
})

test('a list the server refuses shows the error state', async ({ page }) => {
	await page.route('**/remote.php/dav/versions/**', (route) => route.fulfill({ status: 403, body: '' }))
	await openViewer(page, server.url, MODEL)

	await versionButton(page).click()
	await expect(page.getByRole('dialog', { name: 'Earlier versions' })).toContainText("Couldn't load the versions")
})

test('public share links have no version button', async ({ page }) => {
	await openViewer(page, server.url, MODEL, { user: 'alice', publicToken: 'tok' })
	await expect(page.getByRole('button', { name: 'Comparison' })).toBeVisible()
	await expect(versionButton(page)).toHaveCount(0)
})

test('keyboard: the button, a row and the overlay switch work with Enter', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL)

	await versionButton(page).focus()
	await page.keyboard.press('Enter')
	const row = page.locator('.version-row').first()
	await expect(row).toBeVisible()
	await row.focus()
	await page.keyboard.press('Enter')

	const overlay = page.getByRole('button', { name: 'Overlay' })
	await overlay.focus()
	await page.keyboard.press('Enter')
	await expect(overlay).toHaveAttribute('aria-pressed', 'true')
})

test('Escape closes the version list', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL)

	await versionButton(page).click()
	const dialog = page.getByRole('dialog', { name: 'Earlier versions' })
	await expect(dialog.locator('.version-row')).toHaveCount(2)
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
})

test('closing the version list while it loads cancels the request, and a list that arrives late is not shown', async ({ page }) => {
	const failed: string[] = []
	page.on('requestfailed', (request) => { if (request.url().includes('/remote.php/dav/versions/')) failed.push(request.failure()?.errorText ?? '') })
	await page.route('**/remote.php/dav/versions/**', async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 1500))
		await route.fulfill({ status: 207, contentType: 'application/xml; charset=utf-8', body: fixture('owner-two-versions.xml') }).catch(() => {})
	})
	await openViewer(page, server.url, MODEL)
	await versionButton(page).click()
	await expect(page.getByRole('dialog')).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(page.getByRole('dialog')).toBeHidden()
	await expect.poll(() => failed.length).toBe(1)
})

/**
 * Pick the first earlier version (a 20 mm cube) against the open 10 mm one. In the file's
 * coordinates both start at the origin, so the open cube lies inside the earlier one: all
 * of it is material that was taken away, its far corner 10 mm in.
 * @param page - the page
 */
async function compareWithVersion(page: Page) {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	const opened = await openViewer(page, server.url, MODEL)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await expect(page.getByRole('button', { name: 'Overlay' })).toBeVisible()
	return opened
}

/** How many of the scene's objects draw over a model rather than being part of one. */
const overlayCount = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	return viewer.scene.children.filter((child: any) => child.userData?.viewerOverlay).length
})

test('Changes colours what changed, says how much, and takes the colours away again', async ({ page }) => {
	const { errors } = await compareWithVersion(page)
	const changes = page.getByRole('button', { name: /^Changes/ })
	await expect(changes).toHaveAttribute('aria-pressed', 'false')

	await changes.click()

	await expect(changes).toHaveAttribute('aria-pressed', 'true')
	const key = page.locator('.diff-changes')
	await expect(key).toContainText('Nothing added')
	// The earlier cube is twice as large from the same corner: its far corner is 10√3 off
	await expect(key).toContainText('Removed, up to 17.3 mm')
	// The colours on the open model, and what is no longer there
	await expect.poll(() => overlayCount(page)).toBe(2)

	await changes.click()
	await expect(changes).toHaveAttribute('aria-pressed', 'false')
	await expect(key).toBeHidden()
	expect(await overlayCount(page)).toBe(0)
	expect(errors).toEqual([])
})

/** A plate of 100 x 60 x 10 as an STL, with or without a round hole through its middle. */
function stlPlate(withHole: boolean): string {
	const shape = new THREE.Shape([[0, 0], [100, 0], [100, 60], [0, 60]].map(([x, y]) => new THREE.Vector2(x, y)))
	if (withHole) {
		shape.holes.push(new THREE.Path(Array.from({ length: 32 }, (_, i) => new THREE.Vector2(50 + 10 * Math.cos(Math.PI * i / 16), 30 + 10 * Math.sin(Math.PI * i / 16)))))
	}
	const { array } = new THREE.ExtrudeGeometry(shape, { depth: 10, bevelEnabled: false }).attributes.position
	const facets = Array.from({ length: array.length / 9 }, (_, i) => ['facet normal 0 0 0', 'outer loop', ...[0, 3, 6].map((k) => `vertex ${Array.from(array.slice(i * 9 + k, i * 9 + k + 3)).join(' ')}`), 'endloop', 'endfacet'].join('\n'))
	return ['solid plate', ...facets, 'endsolid plate'].join('\n')
}

test('Changes shows a hole drilled through since the earlier version, and where the face was', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'), stlPlate(false))
	const { errors } = await openViewer(page, server.url, { id: 5153, name: 'plate.stl', body: stlPlate(true) }, { user: 'alice' })
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await page.getByRole('button', { name: /^Changes/ }).click()

	const key = page.locator('.diff-changes')
	await expect(key).toContainText(/Removed, up to (9\.\d+|10\.0) mm/)
	await expect(key).toContainText('Nothing added')
	await expect.poll(() => overlayCount(page)).toBe(2)
	// What is gone stays on the model once it has been drawn, however far that is from the origin
	const offModel = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const gone = viewer.scene.children.find((child: any) => child.name === 'tdv-changes-gone')
		return gone.visible ? Math.max(...gone.matrixWorld.elements.map((value: number, i: number) => Math.abs(value - viewer.modelRoot.matrixWorld.elements[i]))) : Infinity
	})
	await expect.poll(offModel).toBeLessThan(1e-6)
	expect(errors).toEqual([])
})

test('a smallest change typed in the key measures again with it, and Automatic puts the size back', async ({ page }) => {
	const { errors } = await compareWithVersion(page)
	const changes = page.getByRole('button', { name: /^Changes/ })
	await changes.click()
	const key = page.locator('.diff-changes')
	await expect(key).toContainText('Removed, up to 17.3 mm')
	const size = key.getByRole('spinbutton', { name: /^Smallest change coloured, in/ })

	// Past the largest change: nothing is coloured, and the key says so with the size typed
	await size.fill('18')
	await size.press('Enter')
	await expect(key).toContainText('Nothing changed by more than 18.0 mm')
	await expect.poll(() => overlayCount(page)).toBe(0)
	await expect(size).toBeFocused()

	// Off and on: the size is kept
	await changes.click()
	await changes.click()
	await expect(key).toContainText('Nothing changed by more than 18.0 mm')

	// With the tools panel open, the key stands beside it, where the pointer reaches it
	await key.getByRole('button', { name: 'Automatic' }).click()
	await expect(key).toContainText('Removed, up to 17.3 mm')
	await expect.poll(() => overlayCount(page)).toBe(2)
	await expect(key.getByRole('button', { name: 'Automatic' })).toHaveCount(0)
	await expect(size).toBeFocused()
	expect(errors).toEqual([])
})

test('pointing at the coloured model reads the change there', async ({ page }) => {
	await compareWithVersion(page)
	await page.getByRole('button', { name: /^Changes/ }).click()
	await expect(page.locator('.diff-changes')).toContainText('Removed')
	// With the tools panel open, the comparison's panel stands beside it, over the cube
	await page.getByRole('button', { name: 'Close panel' }).click()
	await expect(page.locator('.comparison-diff-overlay')).not.toHaveClass(/is-offset/)

	// Where the open cube's middle is on screen
	const target = await page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const camera = viewer.camera.camera.value
		const canvas = viewer.renderer.domElement
		let mesh: any = null
		viewer.modelRoot.traverse((child: any) => { if (!mesh && child.isMesh && !child.userData?.viewerOverlay) mesh = child })
		mesh.geometry.computeBoundingBox()
		const point = mesh.geometry.boundingBox.getCenter(mesh.position.clone()).applyMatrix4(mesh.matrixWorld).project(camera)
		const rect = canvas.getBoundingClientRect()
		return { x: rect.left + (point.x + 1) / 2 * rect.width, y: rect.top + (1 - point.y) / 2 * rect.height }
	})
	await page.mouse.move(target.x, target.y)
	await page.mouse.move(target.x + 2, target.y + 2)

	await expect(page.locator('.diff-changes')).toContainText(/Here: \u2066−\d[^\u2069]*mm\u2069/)
})

test('leaving comparison takes the change colours with it', async ({ page }) => {
	await compareWithVersion(page)
	await page.getByRole('button', { name: /^Changes/ }).click()
	await expect.poll(() => overlayCount(page)).toBe(2)

	await page.locator('.slide-out-panel').getByRole('button', { name: /^Comparison/ }).click()

	await expect.poll(() => overlayCount(page)).toBe(0)
})

/** A bracket: a base, an upright and a lug, as boxes [min, max] in millimetres. */
const BRACKET: number[][][] = [
	[[0, 0, 0], [30, 10, 10]],
	[[0, 0, 10], [10, 10, 25]],
	[[20, 10, 0], [30, 15, 5]],
]

/**
 * Boxes as an ASCII STL, each corner put through `place`.
 * @param boxes - [min, max] per box
 * @param place - Where a corner goes
 */
function stlBoxes(boxes: number[][][], place: (p: number[]) => number[] = (p) => p): string {
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	const facets = boxes.flatMap(([min, max]) => {
		const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
			.map((c) => place(c.map((k, axis) => (k ? max[axis] : min[axis]))))
		return quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]).map((triangle) => [
			'facet normal 0 0 0', 'outer loop',
			...triangle.map((i) => `vertex ${corners[i].join(' ')}`),
			'endloop', 'endfacet',
		].join('\n'))
	})
	return ['solid bracket', ...facets, 'endsolid bracket'].join('\n')
}

// The same bracket exported by another tool: a quarter turn about Z, and moved
const turnedAndMoved = ([x, y, z]: number[]) => [-y + 40, x - 15, z + 7]

/**
 * Open the bracket and compare it with an earlier version that is the same bracket turned and
 * moved.
 * @param page - the page
 */
async function compareWithMovedBracket(page: Page) {
	await mockVersions(page, fixture('owner-two-versions.xml'), Buffer.from(stlBoxes(BRACKET, turnedAndMoved)))
	const opened = await openViewer(page, server.url, { id: 5153, name: 'bracket.stl', body: stlBoxes(BRACKET) })
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await expect(page.getByRole('button', { name: /^Align/ })).toBeVisible()
	return opened
}

/** The open model's and the compared model's boxes in the world, as [min xyz, max xyz]. */
const worldBoxes = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const v = viewer.modelRoot.position.clone()
	const box = (root: any) => {
		const min = [Infinity, Infinity, Infinity]
		const max = [-Infinity, -Infinity, -Infinity]
		root.updateMatrixWorld(true)
		root.traverse((child: any) => {
			if (!child.isMesh || child.userData?.tdvHelper || child.userData?.viewerOverlay) {
				return
			}
			const position = child.geometry.attributes.position
			for (let i = 0; i < position.count; i++) {
				v.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld)
				v.toArray().forEach((value: number, axis: number) => {
					min[axis] = Math.min(min[axis], value)
					max[axis] = Math.max(max[axis], value)
				})
			}
		})
		return [...min, ...max]
	}
	const wrapper = viewer.scene.children.find((child: any) => child.userData?.comparisonWrapper)
	return [box(viewer.modelRoot), box(wrapper)]
})

test('Align lays a version that was turned and moved on the model, says how close, and takes it away again', async ({ page }) => {
	const { errors } = await compareWithMovedBracket(page)
	const align = page.getByRole('button', { name: /^Align/ })
	await expect(align).toHaveAttribute('aria-pressed', 'false')
	// Laid out beside the open model, not on it
	const [openBefore, beside] = await worldBoxes(page)
	expect(beside.some((value, i) => Math.abs(value - openBefore[i]) > 5)).toBe(true)

	await align.click()

	await expect(align).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	await expect(page.locator('.diff-aligned')).toHaveText(/Aligned: half the points within 0\.\d+ mm/)
	await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true')
	const [open, compared] = await worldBoxes(page)
	compared.forEach((value, i) => expect(Math.abs(value - open[i])).toBeLessThan(0.5))
	// Changes measures the two where they are aligned: the same bracket
	const changes = page.getByRole('button', { name: /^Changes/ })
	await changes.click()
	await expect(changes).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	await expect(page.locator('.diff-changes')).toContainText('Nothing changed by more than')

	await align.click()

	await expect(align).toHaveAttribute('aria-pressed', 'false')
	await expect(page.locator('.diff-aligned')).toBeHidden()
	// Its colours were measured where it was aligned
	await expect(page.locator('.diff-changes')).toBeHidden()
	// A version goes back to its file's coordinates, under Overlay still
	const [, back] = await worldBoxes(page)
	expect(back.some((value, i) => Math.abs(value - compared[i]) > 5)).toBe(true)
	expect(errors).toEqual([])
})

/**
 * Answer the saved alignments of the open model from `store`, as the server would: a GET
 * reads the pair's fit, a PUT saves one and a DELETE forgets it. Registered after the viewer
 * opens, so it is asked before the file settings route.
 * @param page - the page
 * @param store - The fits saved, by pair, and every request made
 */
async function routeAlignments(page: Page, store: { fits: Record<string, object>, requests: string[] }) {
	await page.route(/\/api\/file-settings\/5153\/alignments\//, (route) => {
		const request = route.request()
		const pair = decodeURIComponent(request.url().split('/alignments/')[1].split('?')[0])
		store.requests.push(`${request.method()} ${pair}`)
		if (request.method() === 'PUT') {
			const { matrix, medianMm, openScale } = request.postDataJSON()
			store.fits[pair] = { matrix, medianMm, openScale }
		} else if (request.method() === 'DELETE') {
			delete store.fits[pair]
		}
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ canEdit: true, alignment: store.fits[pair] ?? null }) })
	})
}

test('a fit saved for a version is laid when the version is compared again, and can be forgotten', async ({ page }) => {
	test.setTimeout(90000)
	const store = { fits: {} as Record<string, any>, requests: [] as string[] }
	await mockVersions(page, fixture('owner-two-versions.xml'), Buffer.from(stlBoxes(BRACKET, turnedAndMoved)))
	const { errors } = await openViewer(page, server.url, { id: 5153, name: 'bracket.stl', body: stlBoxes(BRACKET) })
	await routeAlignments(page, store)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	const align = page.getByRole('button', { name: /^Align/ })
	await expect(align).toBeVisible()
	// Asked for once it is laid out, and none saved
	await expect.poll(() => store.requests).toEqual([expect.stringMatching(/^GET version-\d+$/)])
	const pair = store.requests[0].split(' ')[1]
	await expect(page.getByRole('button', { name: 'Save alignment' })).toBeHidden()

	await align.click()
	await expect(page.locator('.diff-aligned')).toHaveText(/Aligned: half the points within 0\.\d+ mm/, { timeout: 30000 })
	await page.getByRole('button', { name: 'Save alignment' }).click()

	await expect(page.locator('.diff-aligned')).toContainText(/Aligned as saved: half the points within 0\.\d+ mm/)
	await expect(page.getByRole('button', { name: 'Save alignment' })).toBeHidden()
	expect(store.fits[pair].matrix).toHaveLength(16)

	// The same version compared again in a viewer opened afresh: laid where it was saved.
	// The tools panel opens itself as it was left (localStorage), so it is not toggled,
	// which would close it
	await openViewer(page, server.url, { id: 5153, name: 'bracket.stl', body: stlBoxes(BRACKET) }, { user: 'alice', openPanel: false })
	await expect(page.locator('.slide-out-panel')).toBeVisible()
	await routeAlignments(page, store)
	await versionButton(page).click()
	await page.locator('.version-row').first().click()

	await expect(align).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	await expect(page.locator('.diff-aligned')).toContainText('Aligned as saved: half the points within')
	await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true')
	const [open, compared] = await worldBoxes(page)
	compared.forEach((value, i) => expect(Math.abs(value - open[i])).toBeLessThan(0.5))

	await page.getByRole('button', { name: 'Forget' }).click()

	await expect.poll(() => store.fits[pair]).toBeUndefined()
	// Still aligned, and the fit in view can be saved again
	await expect(page.locator('.diff-aligned')).toHaveText(/^\s*Aligned: half the points within/)
	await expect(page.getByRole('button', { name: 'Save alignment' })).toBeVisible()
	expect(errors).toEqual([])
})

/**
 * Boxes as an ASCII PLY mesh.
 * @param boxes - [min, max] per box
 */
function plyBoxes(boxes: number[][][]): string {
	const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
	const vertices: string[] = []
	const faces: string[] = []
	boxes.forEach(([min, max], b) => {
		for (const c of [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]) {
			vertices.push(c.map((k, axis) => (k ? max[axis] : min[axis])).join(' '))
		}
		quads.forEach((quad) => faces.push(`4 ${quad.map((i) => b * 8 + i).join(' ')}`))
	})
	return ['ply', 'format ascii 1.0', `element vertex ${vertices.length}`, 'property float x', 'property float y', 'property float z',
		`element face ${faces.length}`, 'property list uchar int vertex_indices', 'end_header', ...vertices, ...faces, ''].join('\n')
}

/**
 * Points as an ASCII PLY scan.
 * @param points - xyz per point
 */
function plyPoints(points: number[][]): string {
	return ['ply', 'format ascii 1.0', `element vertex ${points.length}`, 'property float x', 'property float y', 'property float z',
		'end_header', ...points.map((p) => p.join(' ')), ''].join('\n')
}

test('Changes colours a scan where it stands off the mesh compared with it, and takes the colours away again', async ({ page }) => {
	// A scan of the bracket's base: its top face, with a bump 2 mm proud of it and a dent 1 mm into it
	const top: number[][] = []
	for (let x = 12; x <= 28; x += 2) {
		for (let y = 1; y <= 9; y += 2) {
			top.push([x, y, 10])
		}
	}
	const scan = [...top, [20, 5, 12], [21, 5, 12], [22, 5, 12], [14, 3, 9], [15, 3, 9]]
	await mockVersions(page, fixture('owner-two-versions.xml'), Buffer.from(plyBoxes(BRACKET)))
	const { errors } = await openViewer(page, server.url, { id: 5154, name: 'bracket.ply', body: plyPoints(scan) })
	const colours = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const group = viewer.scene.children.find((child: any) => child.name === 'tdv-scan-changes')
		return group ? group.children.map((points: any) => Array.from(points.geometry.getAttribute('change').array).map((value: any) => Math.round(value * 10) / 10)) : null
	})

	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	const changes = page.getByRole('button', { name: /^Changes/ })
	await changes.click()

	await expect(changes).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	const key = page.locator('.diff-changes')
	await expect(key).toContainText('Added, up to')
	await expect(key).toContainText('Removed, up to')
	// The bump's three points are added, 2 mm out; the dent's two removed, 1 mm in; the rest lie on it
	await expect.poll(colours).toEqual([[2, 2, 2], [-1, -1]])

	await changes.click()
	await expect(changes).toHaveAttribute('aria-pressed', 'false')
	await expect.poll(colours).toBeNull()
	expect(errors).toEqual([])
})

test('a far size typed for a pair is kept, and used when the viewer compares the pair again', async ({ page }) => {
	const top: number[][] = []
	for (let x = 12; x <= 28; x += 2) {
		for (let y = 1; y <= 9; y += 2) {
			top.push([x, y, 10])
		}
	}
	const scan = [...top, [20, 5, 12], [21, 5, 12], [5, 5, -20], [15, 5, -20], [25, 5, -20], [35, 5, -20]]
	await mockVersions(page, fixture('owner-two-versions.xml'), Buffer.from(plyBoxes(BRACKET)))
	const file = { id: 5155, name: 'bracket.ply', body: plyPoints(scan) }
	const { errors } = await openViewer(page, server.url, file)
	const compareChanges = async () => {
		await versionButton(page).click()
		await page.locator('.version-row').first().click()
		await page.getByRole('button', { name: /^Changes/ }).click()
	}
	const key = page.locator('.diff-changes')
	const far = key.getByRole('spinbutton', { name: /^Leave out points further than this, in/ })

	await compareChanges()
	await expect(key).toContainText('Added, up to 20.6 m', { timeout: 30000 })
	await far.fill('5')
	await far.press('Enter')
	await expect(key).toContainText('4 points further than 5.00 m left out')

	// Opened again, as on another day: the tools panel is open as it was left
	await openViewer(page, server.url, file, { user: 'alice', openPanel: false })
	await expect(page.locator('.slide-out-panel')).toBeVisible()
	await compareChanges()

	await expect(key).toContainText('4 points further than 5.00 m left out', { timeout: 30000 })
	await expect(far).toHaveValue('5.00')
	expect(errors).toEqual([])
})

test('a scan\'s points far from the mesh, the bench it sat on, are left out with a size typed, counted, and drawn grey', async ({ page }) => {
	// The base's top face with a bump 2 proud of it, and four points of the bench 20 under the base
	// (a PLY is in metres: the key writes them so)
	const top: number[][] = []
	for (let x = 12; x <= 28; x += 2) {
		for (let y = 1; y <= 9; y += 2) {
			top.push([x, y, 10])
		}
	}
	const scan = [...top, [20, 5, 12], [21, 5, 12], [5, 5, -20], [15, 5, -20], [25, 5, -20], [35, 5, -20]]
	await mockVersions(page, fixture('owner-two-versions.xml'), Buffer.from(plyBoxes(BRACKET)))
	const { errors } = await openViewer(page, server.url, { id: 5154, name: 'bracket.ply', body: plyPoints(scan) })
	const added = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const group = viewer.scene.children.find((child: any) => child.name === 'tdv-scan-changes')
		return group ? group.children[0].geometry.getAttribute('change').count : null
	})
	// The points left out, drawn grey
	const grey = () => page.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const group = viewer.scene.children.find((child: any) => child.name === 'tdv-scan-changes')
		const points = group?.children.find((child: any) => child.name === 'tdv-scan-changes-left-out')
		return points ? points.geometry.getAttribute('position').count : 0
	})

	await versionButton(page).click()
	await page.locator('.version-row').first().click()
	await page.getByRole('button', { name: /^Changes/ }).click()
	const key = page.locator('.diff-changes')
	// The bench's furthest point, past the base's end
	await expect(key).toContainText('Added, up to 20.6 m', { timeout: 30000 })
	await expect.poll(added).toBe(6)
	expect(await grey()).toBe(0)

	const far = key.getByRole('spinbutton', { name: /^Leave out points further than this, in/ })
	await far.fill('5')
	await far.press('Enter')

	await expect(key).toContainText('4 points further than 5.00 m left out')
	await expect(key).toContainText('Added, up to 2.00 m')
	await expect.poll(added).toBe(2)
	await expect.poll(grey).toBe(4)
	await expect(key.locator('.diff-swatch-left-out')).toBeVisible()
	await expect(far).toBeFocused()
	expect(errors).toEqual([])
})

const viewLink = (view: object) => `1.${Buffer.from(JSON.stringify(view)).toString('base64url')}`
const readViewLink = (value: string) => JSON.parse(Buffer.from(value.slice(2), 'base64url').toString())

test('a view link names the version compared, Overlay and Changes, and opens them again', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	const { errors } = await compareWithVersion(page)
	await page.getByRole('button', { name: 'Overlay' }).click()
	await page.getByRole('button', { name: /^Changes/ }).click()
	const key = page.locator('.diff-changes')
	await expect(key).toContainText('Removed, up to 17.3 mm')
	const size = key.getByRole('spinbutton', { name: /^Smallest change coloured, in/ })
	await size.fill('18')
	await size.press('Enter')
	await expect(key).toContainText('Nothing changed by more than 18.0 mm')

	await page.locator('.slide-out-panel').getByRole('button', { name: /^Copy link to this view/ }).click()
	const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()))
	const compared = readViewLink(copied.searchParams.get('view')!).v
	expect(compared).toEqual({ s: 'v', i: expect.stringMatching(/^[0-9]+$/), o: 1, x: 1, t: 18 })

	// Opened by someone with none of the sizes kept: the link's size is used
	await page.evaluate(() => localStorage.removeItem('threedviewer:changes-sizes'))
	await openViewer(page, server.url, MODEL, { user: 'alice', openPanel: false, query: `view=${copied.searchParams.get('view')}` })
	await expect(page.locator('.diff-label-comp')).not.toHaveText('', { timeout: 30000 })
	await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true')
	await expect(page.getByRole('button', { name: /^Changes/ })).toHaveAttribute('aria-pressed', 'true')
	await expect(key).toContainText('Nothing changed by more than 18.0 mm', { timeout: 30000 })
	await expect(size).toHaveValue('18.0')
	expect(errors).toEqual([])
})

test('a view link to a version no longer kept says so, and opens the model alone', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	await openViewer(page, server.url, MODEL, { user: 'alice', query: `view=${viewLink({ c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 }, v: { s: 'v', i: '1000000001' } })}` })
	await expect(page.getByText("Couldn't open the comparison in this link")).toBeVisible({ timeout: 30000 })
	await expect(page.locator('.diff-label-comp')).toHaveCount(0)
	await expect(versionButton(page)).toBeVisible()
})

/** The camera, in the open model's own space, which is what a link holds. */
const cameraInModel = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const model = viewer.modelRoot
	model.updateWorldMatrix(true, false)
	return model.worldToLocal(viewer.camera.camera.value.position.clone()).toArray() as number[]
})

/**
 * How far the camera is from a place in the open model's own space, at every frame from when there
 * is a compared model: what the reader sees.
 * @param page - the page, before it is opened
 * @param from - the place
 */
async function watchCamera(page: Page, from: number[]) {
	await page.addInitScript((place) => {
		const seen: number[] = (window as any).__offLink = []
		const look = () => {
			const viewer = (window as any).__THREEDVIEWER_APP?.$.subTree?.component?.proxy.$refs.viewer
			if (viewer?.hasComparisonModel && viewer.modelRoot) {
				viewer.modelRoot.updateWorldMatrix(true, false)
				const at = viewer.modelRoot.worldToLocal(viewer.camera.camera.value.position.clone()).toArray()
				seen.push(at.reduce((sum: number, value: number, axis: number) => sum + Math.abs(value - place[axis]), 0))
			}
			requestAnimationFrame(look)
		}
		requestAnimationFrame(look)
	}, from)
	return () => page.evaluate(() => (window as any).__offLink as number[])
}

for (const [name, changes] of [['no Changes', {}], ['Changes', { x: 1 }]] as const) {
	test(`a view link with Overlay and ${name} shows its sender's camera from the first frame, not the fit Overlay makes`, async ({ page }) => {
		await mockVersions(page, fixture('owner-two-versions.xml'))
		const offLink = await watchCamera(page, [30, 40, 50])
		const view = viewLink({ c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 }, v: { s: 'v', i: '1793160498', o: 1, ...changes } })
		const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice', query: `view=${view}` })
		await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
		await expect(page.getByRole('button', { name: /^Changes/ })).toHaveAttribute('aria-pressed', changes.x ? 'true' : 'false', { timeout: 30000 })
		await expect.poll(async () => (await offLink()).length, { timeout: 30000 }).toBeGreaterThan(5)
		expect(Math.max(...await offLink())).toBeLessThan(1)
		expect(errors).toEqual([])
	})
}

/**
 * Open a link with Overlay whose question for the pair's saved fit waits for an answer.
 * @param page - the page
 * @return `asked`, settled once it is asked, `answer`, which answers that none is saved, and the page's errors
 */
async function openLinkWithSlowFit(page: Page) {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	let opened = () => {}
	const routed = new Promise<void>((resolve) => { opened = resolve })
	// The versions are listed only once the route below is there: the viewer's own come later and win
	await page.route('**/remote.php/dav/versions/**', async (route) => {
		await routed
		await route.fallback()
	})
	const view = viewLink({ c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 }, v: { s: 'v', i: '1793160498', o: 1 } })
	const { errors } = await openViewer(page, server.url, MODEL, { user: 'alice', query: `view=${view}` })
	let answer = () => {}
	const answered = new Promise<void>((resolve) => { answer = resolve })
	let ask = () => {}
	const asked = new Promise<void>((resolve) => { ask = resolve })
	await page.route(/\/alignments\//, async (route) => {
		ask()
		await answered
		await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ canEdit: true, alignment: null }) })
	})
	opened()
	return { errors, asked, answer }
}

test('a view link with Overlay shows its sender\'s camera while the answer about a saved fit is slow', async ({ page }) => {
	const offLink = await watchCamera(page, [30, 40, 50])
	const { errors, asked, answer } = await openLinkWithSlowFit(page)
	await asked
	const before = (await offLink()).length
	await expect.poll(async () => (await offLink()).length, { timeout: 30000 }).toBeGreaterThan(before + 5)
	expect(Math.max(...await offLink())).toBeLessThan(1)

	answer()
	await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	const laid = (await offLink()).length
	await expect.poll(async () => (await offLink()).length, { timeout: 30000 }).toBeGreaterThan(laid + 5)
	expect(Math.max(...await offLink())).toBeLessThan(1)
	expect(errors).toEqual([])
})

test('a reader who turns the model while a link asks for a saved fit keeps their view', async ({ page }) => {
	const { asked, answer } = await openLinkWithSlowFit(page)
	await asked
	const canvas = (await page.locator('canvas').first().boundingBox())!
	const [x, y] = [canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.6]
	await page.mouse.move(x, y)
	await page.mouse.down()
	await page.mouse.move(x + 120, y + 20, { steps: 5 })
	await page.mouse.up()
	// Until it has come to rest
	let theirs = await cameraInModel(page)
	const apart = (a: number[], b: number[]) => a.reduce((sum, value, axis) => sum + Math.abs(value - b[axis]), 0)
	await expect.poll(async () => {
		const last = theirs
		theirs = await cameraInModel(page)
		return apart(theirs, last)
	}, { intervals: [300], timeout: 30000 }).toBeLessThan(0.001)
	expect(apart(theirs, [30, 40, 50])).toBeGreaterThan(5)

	answer()
	await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	await page.waitForTimeout(500)
	expect(apart(await cameraInModel(page), theirs)).toBeLessThan(0.1)
})

test('Fit Both frames the two models after a link with Overlay has put its camera', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	const view = viewLink({ c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 }, v: { s: 'v', i: '1793160498', o: 1 } })
	await openViewer(page, server.url, MODEL, { user: 'alice', query: `view=${view}` })
	await expect(page.getByRole('button', { name: 'Overlay' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30000 })
	const offLink = async () => (await cameraInModel(page)).reduce((sum, value, axis) => sum + Math.abs(value - [30, 40, 50][axis]), 0)
	await expect.poll(offLink).toBeLessThan(1)
	await page.getByRole('button', { name: 'Fit Both' }).click()
	await expect.poll(offLink).toBeGreaterThan(10)
})

test('a size typed after opening a link is kept, and the link\'s other size is not', async ({ page }) => {
	await mockVersions(page, fixture('owner-two-versions.xml'))
	const view = viewLink({ c: { p: [30, 40, 50], t: [5, 5, 5], z: 1, o: 0 }, v: { s: 'v', i: '1793160498', x: 1, t: 18, d: 5000 } })
	await openViewer(page, server.url, MODEL, { user: 'alice', query: `view=${view}` })
	const key = page.locator('.diff-changes')
	await expect(key).toContainText('Nothing changed by more than 18.0 mm', { timeout: 30000 })
	expect(await page.evaluate(() => localStorage.getItem('threedviewer:changes-sizes'))).toBeNull()

	await key.getByRole('button', { name: 'Automatic' }).click()
	await expect(key).toContainText('Removed, up to 17.3 mm')
	// Automatic and no far size typed: nothing is kept for the pair, not the link's 5 m
	expect(await page.evaluate(() => localStorage.getItem('threedviewer:changes-sizes') ?? '')).not.toContain('5000')
})
