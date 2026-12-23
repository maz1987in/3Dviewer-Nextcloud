/**
 * Send to Slicer's dialog: closed while a send is still under way, what that send does
 * afterwards must not reach a dialog opened since; and a 3MF stood on its side in Print
 * check goes as it lies there, or as its file when that is asked for.
 */
import { test, expect } from '@playwright/test'
import { strToU8, strFromU8, unzipSync, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { startServer, openViewer, stlCube } from './helpers/viewerServer'

const MODEL = { id: 7191, name: 'cube.stl', body: stlCube(10) }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

test('a send closed half way does not close the dialog opened after it', async ({ page }) => {
	const uploads: Buffer[] = []
	await page.route('**/apps/threedviewer/api/slicer/temp*', (route) => {
		uploads.push(route.request().postDataBuffer() ?? Buffer.alloc(0))
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, downloadUrl: 'http://127.0.0.1:9/model.3mf', fileId: 1 }) })
	})
	const { errors } = await openViewer(page, server.url, MODEL)
	const panel = page.locator('.slide-out-panel')
	const dialog = page.locator('.slicer-modal')
	await panel.locator('.section-header[aria-controls="panel-section-export"]').click()

	await panel.getByRole('button', { name: /^Send to Slicer/ }).click()
	await dialog.getByRole('button', { name: 'Open in BambuStudio' }).click()
	await expect.poll(() => uploads.length).toBe(1)
	// The slicer opens and takes the focus, as it does when it is installed
	await expect(dialog.getByText('Opening in BambuStudio...')).toBeVisible()
	await page.evaluate(() => window.dispatchEvent(new Event('blur')))
	// Closed while it is opening the slicer, and opened again at once
	await dialog.getByRole('button', { name: 'Close' }).first().click()
	await expect(dialog).toHaveCount(0)
	await panel.getByRole('button', { name: /^Send to Slicer/ }).click()
	await expect(dialog.getByRole('button', { name: 'Open in BambuStudio' })).toBeVisible()

	// The first send's end comes and goes; the dialog stays as it was opened
	await page.waitForTimeout(6000)
	await expect(dialog.getByRole('button', { name: 'Open in BambuStudio' })).toBeVisible()
	await expect(dialog.locator('.loading-state')).toHaveCount(0)
	expect(errors).toEqual([])
})

/** A 3MF of one box 10 x 20 x 60 mm, standing on its end. */
function boxThreeMF(): Buffer {
	const corners = [[0, 0, 0], [10, 0, 0], [10, 20, 0], [0, 20, 0], [0, 0, 60], [10, 0, 60], [10, 20, 60], [0, 20, 60]]
	const triangles = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
	const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${
		corners.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${
		triangles.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`
	return Buffer.from(zipSync({
		'[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
		'_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
		'3D/3dmodel.model': strToU8(model),
	}))
}

test('a 3MF laid down in Print check goes to the slicer lying down, or as its file', async ({ page }, testInfo) => {
	test.setTimeout(120000)
	const uploads: Buffer[] = []
	await page.route('**/apps/threedviewer/api/slicer/temp*', (route) => {
		uploads.push(route.request().postDataBuffer() ?? Buffer.alloc(0))
		return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, downloadUrl: 'http://127.0.0.1:9/model.3mf', fileId: uploads.length }) })
	})
	const body = boxThreeMF()
	const { errors } = await openViewer(page, server.url, { id: 7192, name: 'pillar.3mf', body })
	const panel = page.locator('.slide-out-panel')
	const dialog = page.locator('.slicer-modal')
	const card = page.locator('.print-check-card')
	await panel.getByRole('button', { name: /^Print check/ }).click()
	await card.getByRole('button', { name: 'Lay on the best side' }).click()
	await expect(card.getByRole('button', { name: /^Undo/ })).toBeVisible()

	await panel.locator('.section-header[aria-controls="panel-section-export"]').click()
	await panel.getByRole('button', { name: /^Send to Slicer/ }).click()
	await expect(dialog.getByRole('button', { name: 'As placed here' })).toHaveAttribute('aria-pressed', 'true')
	await expect(dialog.getByRole('button', { name: '3MF' })).toHaveAttribute('aria-pressed', 'true')
	await page.screenshot({ path: testInfo.outputPath('placed-3mf.png') })
	await dialog.getByRole('button', { name: 'Open in OrcaSlicer' }).click()
	await expect.poll(() => uploads.length).toBe(1)
	const xml = strFromU8(unzipSync(new Uint8Array(uploads[0]))['3D/3dmodel.model'])
	const heights = [...xml.matchAll(/<vertex [^>]*z="([^"]+)"/g)].map((m) => Number(m[1]))
	expect(Math.max(...heights) - Math.min(...heights)).toBeCloseTo(10, 3)

	await dialog.getByRole('button', { name: 'Close' }).first().click()
	await expect(dialog).toHaveCount(0)
	await panel.getByRole('button', { name: /^Send to Slicer/ }).click()
	await dialog.getByRole('button', { name: 'The original file' }).click()
	await dialog.getByRole('button', { name: 'Open in OrcaSlicer' }).click()
	await expect.poll(() => uploads.length).toBe(2)
	expect(uploads[1].equals(body)).toBe(true)
	await dialog.getByRole('button', { name: 'Close' }).first().click()

	// Stood on another axis, the Export section says which way up the files are
	await expect(panel.getByText('have Z up, as chosen in Print check')).toHaveCount(0)
	await card.getByRole('button', { name: 'Z up' }).click()
	await expect(panel.getByText('have Z up, as chosen in Print check')).toBeVisible()
	await page.screenshot({ path: testInfo.outputPath('z-up-note.png') })
	expect(errors).toEqual([])
})
