/**
 * Paging through a folder in the Viewer app while a large CAD file is read: the read ends
 * when the file is left, and the model opens when the reader comes back.
 */
import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { drawsOf, fileOf, openInFilesViewer, showFile } from './helpers/filesViewerHost'
import { PROJECT_ROOT, startServer, stlCube } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** A STEP file of many cubes in rows, each a product of its own: seconds of OCCT's work */
function manyCubes(count: number): string {
	const [head, rest] = fs.readFileSync(path.join(PROJECT_ROOT, 'tests', 'fixtures', 'cube.step'), 'utf8').split('DATA;\n')
	const body = rest.split('ENDSEC;')[0]
	const cubes = Array.from({ length: count }, (_, i) => body
		.replace(/#(\d+)/g, (_match, id) => `#${Number(id) + i * 200}`)
		.replace(/CARTESIAN_POINT\('',\(([\d.]+),([\d.]+),/g, (_match, x, y) => `CARTESIAN_POINT('',(${Number(x) + (i % 40) * 15}.,${Number(y) + Math.floor(i / 40) * 15}.,`)
		.replace("PRODUCT('Cube','Cube'", `PRODUCT('Cube ${i}','Cube ${i}'`))
	return `${head}DATA;\n${cubes.join('')}ENDSEC;\nEND-ISO-10303-21;\n`
}

test('a large CAD file left while it is read stops being read, and opens on coming back', async ({ page }) => {
	test.setTimeout(120000)
	const started = page.waitForEvent('worker')
	await openInFilesViewer(page, server.url, [{ id: 1, name: 'large.step', body: manyCubes(1500) }, { id: 2, name: 'cube.stl', body: stlCube(10) }])
	const worker = await started
	let ended = false
	worker.once('close', () => { ended = true })
	await page.waitForTimeout(1000)
	expect(ended).toBe(false)

	await showFile(page, 2)
	// Chromium takes two seconds to end a busy worker; the read itself takes ten or more
	await expect.poll(() => ended, { timeout: 6000 }).toBe(true)
	await showFile(page, 1)
	await expect(fileOf(page, 1).locator('.viewer-bottom-actions')).toBeVisible({ timeout: 90000 })
	await expect(fileOf(page, 1).locator('.threedviewer-error')).toHaveCount(0)
	await expect.poll(() => drawsOf(page, 1)).toBeGreaterThan(0)
})
