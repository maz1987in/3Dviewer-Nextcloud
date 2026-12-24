/**
 * CAD and IFC files are read in a worker, so the page keeps answering while a large one is
 * read: Cancel loading ends the read at once, and what opens is what opened before.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { PROJECT_ROOT, startServer, openViewer, type Viewer, type ViewerModel } from './helpers/viewerServer'

const FIXTURES = path.join(PROJECT_ROOT, 'tests', 'fixtures')
const OCCT_SAMPLES = path.join(PROJECT_ROOT, 'node_modules', 'occt-import-js', 'test', 'testfiles')
const sample = (...at: string[]) => fs.readFileSync(path.join(OCCT_SAMPLES, ...at))

const VISITOR: Viewer = { user: null, publicToken: 'cad', lite: true }

/** A STEP file of many cubes in rows, each a product of its own: seconds of OCCT's work */
function manyCubes(count: number): string {
	const [head, rest] = fs.readFileSync(path.join(FIXTURES, 'cube.step'), 'utf8').split('DATA;\n')
	const body = rest.split('ENDSEC;')[0]
	const cubes = Array.from({ length: count }, (_, i) => body
		.replace(/#(\d+)/g, (_match, id) => `#${Number(id) + i * 200}`)
		.replace(/CARTESIAN_POINT\('',\(([\d.]+),([\d.]+),/g, (_match, x, y) => `CARTESIAN_POINT('',(${Number(x) + (i % 40) * 15}.,${Number(y) + Math.floor(i / 40) * 15}.,`)
		.replace("PRODUCT('Cube','Cube'", `PRODUCT('Cube ${i}','Cube ${i}'`))
	return `${head}DATA;\n${cubes.join('')}ENDSEC;\nEND-ISO-10303-21;\n`
}

/**
 * An IFC file of many walls, two openings cut through each: seconds of web-ifc's work,
 * which cuts them one by one
 */
function manyWalls(count: number): string {
	const lines: string[] = []
	for (let i = 0; i < count; i++) {
		const at = 1000 + i * 60
		const guid = (kind: string) => `'${kind}${i.toString(36).toUpperCase().padStart(20, '0')}'`
		const outline = Array.from({ length: 24 }, (_, k) => `#${at + 30 + k}`)
		outline.forEach((ref, k) => {
			const angle = k / 12 * Math.PI
			lines.push(`${ref}=IFCCARTESIANPOINT((${(Math.cos(angle) * (1 + i % 7 / 10)).toFixed(5)},${Math.sin(angle).toFixed(5)}));`)
		})
		lines.push(
			`#${at}=IFCPOLYLINE((${[...outline, outline[0]].join(',')}));`,
			`#${at + 1}=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${at});`,
			`#${at + 2}=IFCEXTRUDEDAREASOLID(#${at + 1},#9,#7,3.);`,
			`#${at + 3}=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#${at + 2}));`,
			`#${at + 4}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${at + 3}));`,
			`#${at + 5}=IFCCARTESIANPOINT((${i % 50 * 3}.,${10 + Math.floor(i / 50) * 3}.,0.));`,
			`#${at + 6}=IFCAXIS2PLACEMENT3D(#${at + 5},#7,#8);`,
			`#${at + 7}=IFCLOCALPLACEMENT(#16,#${at + 6});`,
			`#${at + 8}=IFCWALL(${guid('WA')},#5,'Wall ${i}',$,$,#${at + 7},#${at + 4},$,$);`,
		)
		for (const [opening, height] of [[at + 10, 1], [at + 20, 1.2]]) {
			lines.push(
				`#${opening}=IFCCARTESIANPOINT((0.,${height - 1.3},${height}));`,
				`#${opening + 1}=IFCAXIS2PLACEMENT3D(#${opening},#7,#8);`,
				`#${opening + 2}=IFCLOCALPLACEMENT(#${at + 7},#${opening + 1});`,
				`#${opening + 3}=IFCEXTRUDEDAREASOLID(#22,#9,#7,1.);`,
				`#${opening + 4}=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#${opening + 3}));`,
				`#${opening + 5}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${opening + 4}));`,
				`#${opening + 6}=IFCOPENINGELEMENT(${guid(`O${height > 1 ? 1 : 0}`)},#5,$,$,$,#${opening + 2},#${opening + 5},$,$);`,
				`#${opening + 7}=IFCRELVOIDSELEMENT(${guid(`R${height > 1 ? 1 : 0}`)},#5,$,$,#${at + 8},#${opening + 6});`,
			)
		}
	}
	return fs.readFileSync(path.join(FIXTURES, 'two-walls.ifc'), 'utf8').replace('ENDSEC;\nEND-ISO', `${lines.join('\n')}\nENDSEC;\nEND-ISO`)
}

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => {
	server = await startServer()
})
test.afterAll(async () => { await server.close() })

/** The scripts of the workers a page starts from now on */
function workersOf(page: Page): string[] {
	const scripts: string[] = []
	page.on('worker', (worker) => scripts.push(path.basename(new URL(worker.url()).pathname)))
	return scripts
}

/** Record the longest the page goes without running a timer, from when this is called */
async function watchPage(page: Page) {
	await page.evaluate(() => {
		const w = window as any
		let longest = 0
		let last = performance.now()
		// The gap still open too: this may be asked before the timer it held up runs
		w.__longestGap = () => Math.max(longest, performance.now() - last)
		const beat = () => {
			const now = performance.now()
			longest = Math.max(longest, now - last)
			last = now
			setTimeout(beat, 10)
		}
		beat()
	})
	return () => page.evaluate(() => (window as any).__longestGap() as number)
}

/** What the full viewer holds: each mesh's name, colours and size, and how many triangles */
const modelOf = (page: Page) => page.evaluate(() => {
	const viewer = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
	const meshes: any[] = []
	viewer.modelRoot.traverse((node: any) => {
		if (!node.isMesh) return
		node.geometry.computeBoundingBox()
		const { min, max } = node.geometry.boundingBox
		meshes.push({
			name: node.name,
			colours: [node.material].flat().map((material: any) => material.color.getHexString()),
			size: ['x', 'y', 'z'].map((axis) => Math.round((max[axis] - min[axis]) * 100) / 100),
			triangles: node.geometry.index.count / 3,
			element: node.userData.ifc?.expressID ?? null,
		})
	})
	return meshes
})

for (const { kind, script, large } of [
	{ kind: 'STEP', script: /^cad-worker-/, large: (): ViewerModel => ({ id: 9801, name: 'large.step', body: manyCubes(1500) }) },
	{ kind: 'IFC', script: /^thumbnail-worker-/, large: (): ViewerModel => ({ id: 9801, name: 'large.ifc', body: manyWalls(3000) }) },
]) test(`Cancel loading ends a large ${kind} file while it is being read, and the page answers meanwhile`, async ({ page }) => {
	const scripts = workersOf(page)
	let send = () => {}
	const fileGate = new Promise<void>((resolve) => { send = resolve })
	const requested = page.waitForRequest(/\/api\/file\/9801/)
	const { errors } = await openViewer(page, server.url, large(), { user: 'alice', loads: false, fileGate })
	await requested
	const longestGap = await watchPage(page)
	send()
	// Into the read, which takes ten seconds or more
	await page.waitForTimeout(3000)
	expect(await longestGap()).toBeLessThan(2000)
	expect(scripts).toEqual([expect.stringMatching(script)])
	const [worker] = page.workers()
	const ended = new Promise<void>((resolve) => { worker.once('close', () => resolve()) })

	await page.getByRole('button', { name: 'Cancel loading' }).click()
	await ended
	await expect(page.locator('.loading')).toBeHidden({ timeout: 2000 })
	await expect(page.locator('.error-display')).toHaveCount(0)
	expect(await page.evaluate(() => (window as any).__LOAD_COMPLETE === true)).toBe(false)
	expect(errors).toEqual([])
})

test('leaving the viewer while a large file is being read ends the read', async ({ page }) => {
	const started = page.waitForEvent('worker')
	const { errors } = await openViewer(page, server.url, { id: 9802, name: 'left.step', body: manyCubes(1500) }, { user: 'alice', loads: false })
	const worker = await started
	let ended = false
	worker.once('close', () => { ended = true })
	await page.waitForTimeout(1000)
	expect(ended).toBe(false)

	await page.getByText('By Type').click()
	await expect(page.locator('#viewer-wrapper')).toHaveCount(0)
	// Chromium takes two seconds to end a busy worker; the read itself takes ten or more
	await expect.poll(() => ended, { timeout: 6000 }).toBe(true)
	expect(errors).toEqual([])
})

const CUBE = { colours: ['888888'], size: [10, 10, 10], triangles: 12, element: null }
const BREP = sample('cax-if-brep', 'as1_pe_203.brep')

test.describe('what a worker reads is the model it was', () => {
	for (const { name, body, script, parts } of [
		{ name: 'cube.step', body: fs.readFileSync(path.join(FIXTURES, 'cube.step')), script: /^cad-worker-/, parts: [{ ...CUBE, name: 'Cube' }] },
		{ name: 'cube.igs', body: sample('cube-10x10mm', 'Cube 10x10.igs'), script: /^cad-worker-/, parts: [{ ...CUBE, name: expect.any(String), colours: [expect.any(String)] }] },
		{ name: 'cube.fcstd', body: sample('cube-fcstd', 'cube.FCStd'), script: /^cad-worker-/, parts: [{ ...CUBE, name: expect.any(String), colours: ['ff0000', 'cccccc', '0000ff', '00aa00'] }] },
	]) {
		test(name, async ({ page }) => {
			const scripts = workersOf(page)
			const { errors } = await openViewer(page, server.url, { id: 9810, name, body })
			expect(await modelOf(page)).toEqual(parts)
			expect(scripts).toEqual([expect.stringMatching(script)])
			// Ended with the read, and the memory it took with it
			expect(page.workers()).toEqual([])
			expect(errors).toEqual([])
		})
	}

	test('an assembly as BREP', async ({ page }) => {
		const scripts = workersOf(page)
		const { errors } = await openViewer(page, server.url, { id: 9811, name: 'as1.brep', body: BREP })
		expect((await modelOf(page)).length).toBeGreaterThan(0)
		expect(scripts).toEqual([expect.stringMatching(/^cad-worker-/)])
		expect(errors).toEqual([])
	})

	test('a FreeCAD document of several shapes, all read by one worker', async ({ page }) => {
		const entries = unzipSync(new Uint8Array(sample('cube-fcstd', 'cube.FCStd')))
		const doc = strFromU8(entries['Document.xml'])
		const shape = Object.keys(entries).find((entry) => /\.brp$/.test(entry))!
		delete entries['GuiDocument.xml']
		const body = Buffer.from(zipSync({ ...entries, 'Document.xml': strToU8(doc), 'Second.brp': entries[shape], 'Third.brp': entries[shape] }))
		const scripts = workersOf(page)
		const { errors } = await openViewer(page, server.url, { id: 9812, name: 'three.fcstd', body })
		expect(await modelOf(page)).toHaveLength(3)
		expect(scripts).toHaveLength(1)
		expect(errors).toEqual([])
	})

	test('an IFC, each element with its number and its place', async ({ page }) => {
		const scripts = workersOf(page)
		const served: string[] = []
		page.on('response', (response) => served.push(new URL(response.url()).pathname))
		const { errors } = await openViewer(page, server.url, { id: 9814, name: 'two-walls.ifc', body: fs.readFileSync(path.join(FIXTURES, 'two-walls.ifc')) })
		const wall = { colours: ['ffffff'], size: [4, 0.2, 3], triangles: 12 }
		expect(await modelOf(page)).toEqual([26, 30, 41].map((element) => ({ ...wall, name: expect.stringMatching(new RegExp(`^IFC_${element}_`)), element })))
		expect(scripts).toEqual([expect.stringMatching(/^thumbnail-worker-/)])
		expect(page.workers()).toEqual([])
		// web-ifc's 3.6 MB of JavaScript is not loaded a second time to open the file
		expect(served.filter((file) => /\/ifcRuntime-/.test(file))).toEqual([])
		expect(errors).toEqual([])
	})

	test('in the light viewer of a public link', async ({ page }) => {
		const scripts = workersOf(page)
		const served: string[] = []
		page.on('response', (response) => served.push(new URL(response.url()).pathname))
		const { errors } = await openViewer(page, server.url, { id: 9813, name: 'cube.step', body: fs.readFileSync(path.join(FIXTURES, 'cube.step')) }, VISITOR)
		expect(scripts).toEqual([expect.stringMatching(/^cad-worker-/)])
		// The app's own WASM, and not the page's copy of its glue
		expect(served).toContain('/occt/occt-import-js.wasm')
		expect(served.filter((file) => /occtModule/.test(file))).toEqual([])
		expect(errors).toEqual([])
	})
})

test.describe('a page that can start no worker reads the file itself', () => {
	const STEP = { id: 9820, name: 'cube.step', body: fs.readFileSync(path.join(FIXTURES, 'cube.step')) }

	test('an IFC\'s worker does not load', async ({ page }) => {
		await page.route(/thumbnail-worker-[\w-]+\.mjs/, (route) => route.fulfill({ status: 404, body: '' }))
		const { errors } = await openViewer(page, server.url, { id: 9821, name: 'two-walls.ifc', body: fs.readFileSync(path.join(FIXTURES, 'two-walls.ifc')) })
		expect((await modelOf(page)).map(({ element }) => element)).toEqual([26, 30, 41])
		expect(errors).toEqual([])
	})

	test('its script does not load', async ({ page }) => {
		await page.route(/cad-worker-[\w-]+\.mjs/, (route) => route.fulfill({ status: 404, body: '' }))
		const { errors } = await openViewer(page, server.url, STEP)
		expect(await modelOf(page)).toEqual([{ ...CUBE, name: 'Cube' }])
		expect(errors).toEqual([])
	})

	test('a policy forbids it', async ({ page }) => {
		await page.addInitScript(() => {
			(window as any).Worker = class { constructor() { throw new DOMException('Refused by the policy', 'SecurityError') } }
		})
		const { errors } = await openViewer(page, server.url, STEP)
		expect(await modelOf(page)).toEqual([{ ...CUBE, name: 'Cube' }])
		expect(errors).toEqual([])
	})
})

for (const [kind, name] of [['STEP', 'broken.step'], ['IFC', 'broken.ifc']]) test(`a damaged ${kind} file says so, and is read once`, async ({ page }) => {
	const scripts = workersOf(page)
	const { errors } = await openViewer(page, server.url, { id: 9830, name, body: 'ISO-10303-21;\nnot a model' }, { user: 'alice', loads: false })
	await expect(page.locator('.error-display')).toContainText(`This ${kind} file couldn't be read.`, { timeout: 20000 })
	expect(scripts).toHaveLength(1)
	expect(page.workers()).toEqual([])
	expect(errors).toEqual([])
})
