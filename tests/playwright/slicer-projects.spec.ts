/**
 * 3MF projects of Bambu Studio and PrusaSlicer in the full viewer, as they are drawn and as
 * the tools see them: the filaments' colours on screen, no helper volume, the slicer's names
 * in Parts, and no hole that Print check would blame on the paint. The files are written by
 * hand (tests/unit/loaders/fixtures/slicerProjects.js), not by a slicer.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'
import { bambuProject, boxes, prusaProject } from '../unit/loaders/fixtures/slicerProjects.js'

test.describe.configure({ timeout: 60000 })

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

// A stroke of filament 2 across a triangle, with smaller pieces at its edge (3 splits a piece
// in four, 8 is filament 2 and 4 the first; read from the end), and a face of filament 3
const STROKE = [...'34838488348834848'].reverse().join('')
const FACES = { 4: STROKE, 5: STROKE, 2: '0C', 3: '0C', 6: STROKE }
const HELPER = { at: [-6, -6, -6], size: 24 }

const BAMBU = {
	id: 9601,
	name: 'badge.3mf',
	body: Buffer.from(bambuProject([
		{
			settings: { name: 'Badge', extruder: 1 },
			volumes: [
				{ mesh: boxes([{ paint: FACES }]), settings: { name: 'Body' } },
				{ mesh: boxes([{ at: [11, 0, 0], size: 6 }]), settings: { name: 'Stand', extruder: 4 } },
				{ mesh: boxes([HELPER]), subtype: 'modifier_part', settings: { name: 'Infill here' } },
			],
		},
	], { colours: ['#E03030', '#2050D0', '#F0D020', '#000000'] })),
}

const PRUSA = {
	id: 9602,
	name: 'prusa.3mf',
	body: Buffer.from(prusaProject([{
		settings: { name: 'Badge', extruder: 1 },
		boxes: [{ paint: FACES }, HELPER, { at: [11, 0, 0], size: 6 }],
		volumes: [
			{ first: 0, last: 11, settings: { name: 'Body', volume_type: 'ModelPart' } },
			{ first: 12, last: 23, settings: { name: 'Infill here', volume_type: 'ParameterModifier' } },
			{ first: 24, last: 35, settings: { name: 'Stand', volume_type: 'ModelPart', extruder: 4 } },
		],
	}], { config: '; extruder_colour = "";"";"";""\n; filament_colour = #E03030;#2050D0;#F0D020;#000000' })),
}

/** How many pixels of the canvas are of each kind of colour */
const colours = (page: Page) => page.evaluate(() => {
	const canvas = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer.renderer.domElement
	const copy = document.createElement('canvas')
	copy.width = canvas.width
	copy.height = canvas.height
	const context = copy.getContext('2d')!
	context.drawImage(canvas, 0, 0)
	const { data } = context.getImageData(0, 0, copy.width, copy.height)
	const count = { red: 0, blue: 0, yellow: 0 }
	for (let i = 0; i < data.length; i += 4) {
		const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
		if (r > 90 && g < r / 2 && b < r / 2) count.red++
		if (b > 90 && r < b / 2 && g < b / 1.5) count.blue++
		if (r > 90 && g > r * 0.7 && b < r / 2) count.yellow++
	}
	return count
})

for (const [slicer, model] of Object.entries({ 'Bambu Studio': BAMBU, PrusaSlicer: PRUSA })) {
	test(`a ${slicer} project is drawn in its filaments and its paint, without the helper volume`, async ({ page }, testInfo) => {
		const { errors } = await openViewer(page, server.url, model)
		await expect.poll(async () => Math.min(...Object.values(await colours(page)))).toBeGreaterThan(300)
		await testInfo.attach('project', { body: await page.screenshot({ path: testInfo.outputPath('project.png') }), contentType: 'image/png' })

		const panel = page.locator('.slide-out-panel')
		await panel.getByRole('button', { name: /^Parts/ }).first().click()
		await expect(page.getByRole('tree').getByRole('treeitem')).toHaveCount(2)
		await expect(page.getByRole('treeitem', { name: /Body/ })).toBeVisible()
		await expect(page.getByRole('treeitem', { name: /Stand/ })).toBeVisible()

		await panel.getByRole('button', { name: /^Print check/ }).click()
		const card = page.locator('.print-check-card')
		await expect(card).toContainText('Fits the build volume')
		await expect(card).toContainText('No problems found', { timeout: 15000 })
		await testInfo.attach('print check', { body: await page.screenshot({ path: testInfo.outputPath('print-check.png') }), contentType: 'image/png' })
		expect(errors).toEqual([])
	})
}
