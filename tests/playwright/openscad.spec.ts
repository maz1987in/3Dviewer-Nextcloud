/**
 * An OpenSCAD design: drawn by OpenSCAD's own web build in both viewers, with the settings it
 * offers to change, the files it names, and an STL of it as it is drawn.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import { startServer, openViewer, type Viewer, type ViewerModel } from './helpers/viewerServer'

const BOX: ViewerModel = {
	id: 9701,
	name: 'box.scad',
	body: `// How wide it is
width = 20; // [10:1:100]
style = "plain"; // [plain:Plain, "tall":Tall]
/* [Extras] */
lid = false;
size = [10, 5];
label = "Hi"; // 8
color("red") cube([width, size[0], style == "tall" ? 30 : size[1]]);
if (lid) translate([0, 0, 40]) color("blue") cube([width, 10, 1]);
assert(label != "bad", "Pick another label");
`,
}
const PLAIN: ViewerModel = { id: 9702, name: 'plain.scad', body: 'cube(10);' }
const USES: ViewerModel = { id: 9703, name: 'uses.scad', body: 'use <parts/pin.scad>\ninclude <MCAD/units.scad>\npin(2*mm);\nimport("gone.stl");' }
const FLAT: ViewerModel = { id: 9704, name: 'plate.scad', body: 'n = 2; // [1:5]\nsquare([40, 20]); translate([50, 0]) text(str(n));' }
const BROKEN: ViewerModel = { id: 9705, name: 'broken.scad', body: 'cube(1);\ncube(;' }
const FAULTY: ViewerModel = { id: 9706, name: 'faulty.scad', body: 'lid = true;\ncube(10);\nif (lid) rounded_lid(5);\ntranslate([20, 0, 0]) cube([10, 10, heigth]);' }
// One mistake made 51 times, then five more; and what changes nothing
const MISTAKES: ViewerModel = { id: 9707, name: 'mistakes.scad', body: `n = 1;\nfor (i = [0:50]) cube([i, 1, zz(i)]);\nsphere(5, center=true);\n${[1, 2, 3, 4, 5].map((i) => `lost${i}();`).join('\n')}` }

const LIBRARY: ViewerModel = { id: 9708, name: 'library.scad', body: 'long = 16; // [10:30]\ninclude <BOSL2/std.scad>\ninclude <BOSL2/screws.scad>\ncuboid([30, 20, 10], rounding=3, anchor=BOTTOM) attach(TOP) cyl(d=6, h=8);\nright(40) screw("M6", length=long, anchor=TOP);' }

const VISITOR: Viewer = { user: null, publicToken: 'scad', lite: true }

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** A binary STL's extent along x, y and z */
function extent(stl: Buffer): number[] {
	const low = [Infinity, Infinity, Infinity]
	const high = [-Infinity, -Infinity, -Infinity]
	for (let i = 0; i < stl.readUInt32LE(80); i++) {
		for (let corner = 0; corner < 9; corner++) {
			const value = stl.readFloatLE(84 + i * 50 + 12 + corner * 4)
			low[corner % 3] = Math.min(low[corner % 3], value)
			high[corner % 3] = Math.max(high[corner % 3], value)
		}
	}
	return high.map((value, axis) => Math.round((value - low[axis]) * 100) / 100)
}

async function stl(page: Page) {
	const download = page.waitForEvent('download')
	await page.getByRole('button', { name: 'Download STL' }).click()
	const file = await download
	return { name: file.suggestedFilename(), extent: extent(fs.readFileSync(await file.path())) }
}

/** Wait until the design is drawn with the last change */
async function drawn(page: Page) {
	await expect(page.getByText('Drawing the design…')).toBeVisible()
	await expect(page.getByText('Drawing the design…')).toHaveCount(0)
}

test('a design is drawn with the BOSL2 library the app brings', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, LIBRARY, { user: 'alice' })

	// The box with its peg, half of it inside, and beside it the screw, hanging down, whose
	// thread is a little under 6 across
	expect((await stl(page)).extent).toEqual([57.94, 20, 30])
	expect(errors).toEqual([])
})

test('the full viewer draws a design, again with each setting changed', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, BOX, { user: 'alice' })
	const panel = page.locator('#panel-section-customize')
	await expect(panel.getByRole('group', { name: 'Extras' })).toBeVisible()
	// Z up, as OpenSCAD and a slicer have it
	expect(await stl(page)).toEqual({ name: 'box.stl', extent: [20, 10, 5] })

	await panel.getByRole('spinbutton', { name: 'width' }).fill('60')
	await panel.getByRole('spinbutton', { name: 'width' }).press('Enter')
	await drawn(page)
	expect((await stl(page)).extent).toEqual([60, 10, 5])

	// Held to the limits the design gives
	await panel.getByRole('spinbutton', { name: 'width' }).fill('5000')
	await panel.getByRole('spinbutton', { name: 'width' }).press('Enter')
	await expect(panel.getByRole('spinbutton', { name: 'width' })).toHaveValue('100')
	await panel.getByRole('combobox', { name: 'style' }).selectOption('Tall')
	await panel.getByRole('spinbutton', { name: 'size 1' }).fill('15')
	await panel.getByRole('spinbutton', { name: 'size 1' }).press('Enter')
	await panel.getByRole('checkbox', { name: 'lid' }).check()
	await drawn(page)
	expect((await stl(page)).extent).toEqual([100, 15, 41])

	await panel.getByRole('button', { name: 'Reset' }).click()
	await drawn(page)
	expect((await stl(page)).extent).toEqual([20, 10, 5])
	await expect(panel.getByRole('button', { name: 'Reset' })).toBeDisabled()
	expect(errors).toEqual([])
})

test('a setting the design refuses says why, and leaves the model', async ({ page }) => {
	await openViewer(page, server.url, BOX, { user: 'alice' })
	const panel = page.locator('#panel-section-customize')
	await panel.getByRole('textbox', { name: 'label' }).fill('bad')
	await panel.getByRole('textbox', { name: 'label' }).press('Enter')
	await expect(panel.getByRole('alert')).toContainText('Pick another label')
	await expect(panel.getByRole('button', { name: 'Download STL' })).toBeDisabled()

	await panel.getByRole('button', { name: 'Reset' }).click()
	await expect(panel.getByRole('alert')).toBeEmpty()
	expect((await stl(page)).extent).toEqual([20, 10, 5])
})

test('a design OpenSCAD drew without a part says so, until a setting puts it right', async ({ page }) => {
	await openViewer(page, server.url, FAULTY, { user: 'alice' })
	await expect(page.getByText(/^OpenSCAD reported 3 problems with this design.*rounded_lid/)).toBeVisible()
	const problems = page.locator('#panel-section-customize').getByRole('listitem')
	await expect(problems).toHaveText([
		'Ignoring unknown module \'rounded_lid\' in file faulty.scad, line 3',
		'Ignoring unknown variable "heigth" in file faulty.scad, line 4',
		/^Unable to convert cube/,
	])
	await page.locator('#panel-section-customize').getByRole('checkbox', { name: 'lid' }).uncheck()
	await drawn(page)
	await expect(problems).toHaveCount(2)

	await openViewer(page, server.url, FAULTY, VISITOR)
	await page.getByRole('button', { name: 'Customize' }).click()
	await expect(page.locator('#viewer-design-panel').getByRole('listitem')).toHaveCount(3)
})

test('a mistake in a loop is one problem, and a long list leaves room for the buttons', async ({ page }) => {
	await openViewer(page, server.url, MISTAKES, { user: 'alice' })
	await expect(page.getByText(/^OpenSCAD reported 7 problems with this design.*unknown function 'zz'/)).toBeVisible()
	const panel = page.locator('#panel-section-customize')
	await expect(panel.getByText(/center/)).toHaveCount(0)
	await expect(panel.getByText('Ignoring unknown module \'lost3\'')).toBeVisible()
	await expect(panel.getByText('Ignoring unknown module \'lost4\'')).toBeHidden()
	await panel.getByText('and 2 more').click()
	await expect(panel.getByText('Ignoring unknown module \'lost5\'')).toBeVisible()
})

test('a design without settings has none to show', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, PLAIN, { user: 'alice' })
	await expect(page.locator('#panel-section-scene')).toBeVisible()
	await expect(page.locator('#panel-section-customize')).toHaveCount(0)
	expect(errors).toEqual([])
})

test('the files a design names are read, and one that is not there is named', async ({ page }) => {
	const asked: string[] = []
	await page.route('**/remote.php/dav/files/alice/**', (route) => {
		const path = new URL(route.request().url()).pathname.split('/files/alice/')[1]
		asked.push(path)
		return route.fulfill(path === 'models/parts/pin.scad'
			? { status: 200, body: 'module pin(r) { cylinder(r = r, h = 9); }' }
			: { status: 404, body: '' })
	})
	await openViewer(page, server.url, USES, { user: 'alice' })
	expect(asked).toEqual(expect.arrayContaining(['models/parts/pin.scad', 'models/gone.stl']))
	await expect(page.getByText('gone.stl').first()).toBeVisible()
	await expect(page.getByText('units.scad')).toHaveCount(0)
})

test('a design\'s parameter sets are offered, and the settings saved as one beside it', async ({ page }) => {
	let saved: { body: string, headers: Record<string, string> } | null = null
	const sets = { parameterSets: { Wide: { width: '80', size: '[10, 5]', lid: 'false' }, Tall: { style: 'tall' } }, fileFormatVersion: '1', note: 'kept' }
	await page.route('**/remote.php/dav/files/alice/**', (route) => {
		const request = route.request()
		const path = new URL(request.url()).pathname.split('/files/alice/')[1]
		if (path !== 'models/box.json') {
			return route.fulfill({ status: 404, body: '' })
		}
		if (request.method() === 'PROPFIND') {
			return route.fulfill({ status: 207, contentType: 'application/xml', body: '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/remote.php/dav/files/alice/models/box.json</d:href><d:propstat><d:prop><oc:permissions>RGDNVW</oc:permissions></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>' })
		}
		if (request.method() === 'PUT') {
			saved = { body: request.postData() ?? '', headers: request.headers() }
			return route.fulfill({ status: 204, body: '' })
		}
		return route.fulfill({ status: 200, headers: { ETag: '"one"' }, contentType: 'application/json', body: JSON.stringify(sets) })
	})
	const { errors } = await openViewer(page, server.url, BOX, { user: 'alice' })
	const panel = page.locator('#panel-section-customize')
	const choice = panel.getByRole('combobox', { name: 'Parameter set' })
	await expect(choice).toHaveValue('')

	await choice.selectOption('Wide')
	await drawn(page)
	expect((await stl(page)).extent).toEqual([80, 10, 5])
	await choice.selectOption('Tall')
	await drawn(page)
	expect((await stl(page)).extent).toEqual([20, 10, 30])

	// Changed by hand, the list no longer names a set
	await panel.getByRole('spinbutton', { name: 'width' }).fill('33')
	await panel.getByRole('spinbutton', { name: 'width' }).press('Enter')
	await drawn(page)
	await expect(choice.locator('option:checked')).toHaveText('Changed here')

	await panel.getByRole('button', { name: 'Save as a set' }).click()
	const name = panel.getByRole('textbox', { name: 'Name of the set' })
	await expect(name).toBeFocused()
	await name.fill('Wide')
	await expect(panel.getByText('This replaces the set of the same name.')).toBeVisible()
	await name.fill('Mine')
	await name.press('Enter')
	await expect(panel.getByText('Saved as the set “Mine”.')).toBeVisible()
	await expect(choice).toHaveValue('Mine')
	expect(saved!.headers['if-match']).toBe('"one"')
	expect(JSON.parse(saved!.body)).toEqual({
		...sets,
		parameterSets: { ...sets.parameterSets, Mine: { width: '33', style: 'tall', lid: 'false', size: '[10, 5]', label: 'Hi' } },
	})
	expect(errors).toEqual([])
})

test('a design with no sets offers to save the first, and a visitor never saves', async ({ page }) => {
	await page.route('**/remote.php/dav/files/alice/**', (route) => route.request().method() === 'PROPFIND'
		? route.fulfill({ status: 207, contentType: 'application/xml', body: '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/remote.php/dav/files/alice/models/</d:href><d:propstat><d:prop><oc:permissions>RGDNVCK</oc:permissions></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>' })
		: route.fulfill({ status: 404, body: '' }))
	await openViewer(page, server.url, BOX, { user: 'alice' })
	const panel = page.locator('#panel-section-customize')
	await expect(panel.getByRole('button', { name: 'Save as a set' })).toBeVisible()
	await expect(panel.getByRole('combobox', { name: 'Parameter set' })).toHaveCount(0)

	await openViewer(page, server.url, BOX, VISITOR)
	await page.getByRole('button', { name: 'Customize' }).click()
	await expect(page.locator('#viewer-design-panel').getByRole('checkbox', { name: 'lid' })).toBeVisible()
	await expect(page.getByRole('button', { name: 'Save as a set' })).toHaveCount(0)
})

test('a flat design is a drawing, with its settings and no STL', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, FLAT, { user: 'alice' })
	const panel = page.locator('#panel-section-customize')
	await expect(page.locator('#panel-section-drawing')).toBeVisible()
	await expect(panel.getByRole('button', { name: 'Download STL' })).toHaveCount(0)
	await panel.getByRole('spinbutton', { name: 'n' }).fill('5')
	await panel.getByRole('spinbutton', { name: 'n' }).press('Enter')
	await drawn(page)
	await expect(panel.getByRole('alert')).toBeEmpty()
	expect(errors).toEqual([])
})

test('a design that can\'t be read says where', async ({ page }) => {
	await openViewer(page, server.url, BROKEN, { user: 'alice', loads: false })
	await expect(page.getByText(/syntax error in file broken\.scad, line 2/).first()).toBeVisible({ timeout: 20000 })
})

test('a visitor to a public link changes it too', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, BOX, VISITOR)
	await expect(page.locator('#viewer-design-panel')).toBeHidden()
	await page.getByRole('button', { name: 'Customize' }).click()
	const panel = page.locator('#viewer-design-panel')
	const slider = panel.getByRole('slider', { name: 'width' })
	await slider.focus()
	await slider.press('ArrowRight')
	await drawn(page)
	expect((await stl(page)).extent).toEqual([21, 10, 5])
	expect(errors).toEqual([])
})

test('an embed offers the settings, and the STL only where the link offers downloads', async ({ page }) => {
	const embed = { shareUrl: 'https://cloud.example/s/scad', downloadUrl: null }
	const { errors } = await openViewer(page, server.url, BOX, { user: null, publicToken: 'scadembed', embed })
	await page.getByRole('button', { name: 'Customize' }).click()
	await page.getByRole('checkbox', { name: 'lid' }).check()
	await drawn(page)
	await expect(page.getByRole('button', { name: 'Reset' })).toBeEnabled()
	await expect(page.getByRole('button', { name: 'Download STL' })).toHaveCount(0)
	expect(errors).toEqual([])
})

/** A `view` value as the app writes it: version 1, base64url JSON of UTF-8 */
const viewLink = (view: object) => `1.${Buffer.from(JSON.stringify(view)).toString('base64url')}`
const linked = (value: string) => JSON.parse(Buffer.from(value.slice(2), 'base64url').toString())

/** Wait until the design is drawn with a link's settings, which starts as it opens */
async function drawnFromLink(page: Page) {
	await expect(page.getByText('Drawing the design…')).toHaveCount(0, { timeout: 20000 })
}

test('a view link carries the settings changed, and opens the design with them', async ({ page, context, browser }) => {
	// Two viewers, each drawing the design twice
	test.slow()
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	await openViewer(page, server.url, BOX, { user: 'alice' })
	const panel = page.locator('#panel-section-customize')
	await panel.getByRole('spinbutton', { name: 'width' }).fill('60')
	await panel.getByRole('spinbutton', { name: 'width' }).press('Enter')
	await panel.getByRole('textbox', { name: 'label' }).fill('Größe')
	await panel.getByRole('textbox', { name: 'label' }).press('Enter')
	await drawn(page)
	await page.locator('.slide-out-panel').getByRole('button', { name: /^Copy link to this view/ }).click()
	const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()))
	expect(linked(copied.searchParams.get('view')!).d).toEqual({ width: 60, label: 'Größe' })

	// Whoever the link is sent to, in a browser of their own
	const other = await browser.newPage()
	const { errors } = await openViewer(other, server.url, BOX, { user: 'alice', query: `view=${copied.searchParams.get('view')}` })
	const opened = other.locator('#panel-section-customize')
	await expect(opened).toBeVisible()
	await expect(opened.getByRole('spinbutton', { name: 'width' })).toHaveValue('60')
	await expect(opened.getByRole('textbox', { name: 'label' })).toHaveValue('Größe')
	await drawnFromLink(other)
	// The camera is where the sender's was, on the model as it is drawn with the settings
	const camera = await other.evaluate(() => {
		const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const model = viewer.modelRoot
		model.updateWorldMatrix(true, false)
		return model.worldToLocal(viewer.camera.camera.value.position.clone()).toArray()
	})
	linked(copied.searchParams.get('view')!).c.p.forEach((n: number, i: number) => expect(camera[i]).toBeCloseTo(n, 2))
	expect((await stl(other)).extent).toEqual([60, 10, 5])
	await expect(opened.getByRole('button', { name: 'Reset' })).toBeEnabled()
	expect(errors).toEqual([])
	await other.close()
})

test('a visitor\'s link opens the design with its settings, as far as the design offers them', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	const view = viewLink({ c: { p: [40, 30, 60], t: [0, 0, 0], z: 1 }, d: { width: 30, lid: true, gone: 3, style: 'huge' } })
	const { errors } = await openViewer(page, server.url, BOX, { ...VISITOR, query: `view=${view}` })
	await drawnFromLink(page)
	await page.getByRole('button', { name: 'Customize' }).click()
	const panel = page.locator('#viewer-design-panel')
	await expect(panel.getByRole('slider', { name: 'width' })).toHaveValue('30')
	await expect(panel.getByRole('checkbox', { name: 'lid' })).toBeChecked()
	// The lid stands 40 above the box
	expect((await stl(page)).extent).toEqual([30, 10, 41])

	await page.getByRole('button', { name: 'Copy link to this view' }).click()
	const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()))
	expect(linked(copied.searchParams.get('view')!).d).toEqual({ width: 30, lid: true })
	expect(errors).toEqual([])
})
