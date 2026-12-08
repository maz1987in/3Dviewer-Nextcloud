/**
 * A loose USD stage's layers and textures, found in the user's files where the stage says they
 * are and fetched by id; on a public share, only the images, by name, which is all the server
 * serves there: a layer is a model, and being named by the shared one is not being shared.
 *
 * tests/fixtures/usd-assembly (scripts/make-usd-fixture.py) is served from /scenes: a text
 * root referencing parts/bolt.usdc and parts/nut.usda, the bolt's texture named as
 * ../textures/checker.png; and crate.usdc, a binary stage on its own, as Blender exports one,
 * textured with textures/checker.png.
 */

import fs from 'fs'
import path from 'path'

jest.mock('@nextcloud/router', () => ({
	generateUrl: (p) => `/index.php${p}`,
	// viewer-config pulls this in for its format icons; irrelevant here.
	imagePath: (app, p) => `/apps/${app}/img/${p}`,
	generateOcsUrl: (p, params) => {
		const filled = Object.entries(params || {}).reduce(
			(acc, [k, v]) => acc.replace(`{${k}}`, String(v)),
			p,
		)
		return `/ocs/v2.php/${filled}`
	},
}))

jest.mock('../../../src/utils/dependencyCache.js', () => ({
	getCached: jest.fn(),
	setCached: jest.fn(),
	generateCacheKey: jest.fn(),
	isCacheAvailable: () => false,
}))

// jsdom's Blob predates Blob.text(); browsers have had it since 2019 and the loader
// relies on it to read a material back out. Faithful stand-in over FileReader.
if (typeof Blob.prototype.text !== 'function') {
	Blob.prototype.text = function () {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(reader.result)
			reader.onerror = reject
			reader.readAsText(this)
		})
	}
}


const ASSEMBLY = path.join(__dirname, '..', '..', 'fixtures', 'usd-assembly')
const IDS = { 'scenes/parts/bolt.usdc': 71, 'scenes/parts/nut.usda': 72, 'scenes/textures/checker.png': 73 }

/** @type {string[]} */
let requested

/** The models by id, and what a public share serves by name beside them */
const MODELS = { 70: 'assembly.usda', 80: 'crate.usdc' }
let publicDeps = { 'checker.png': 'textures/checker.png' }

const answer = (where) => {
	const bytes = fs.readFileSync(path.join(ASSEMBLY, where))
	const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
	return { ok: true, status: 200, statusText: 'OK', headers: { get: () => 'application/octet-stream' }, arrayBuffer: async () => buffer }
}

/** Serve the fixture from /scenes: lookups by path, files by id; 404 for anything else */
function serveAssembly() {
	requested = []
	const byId = Object.fromEntries(Object.entries(IDS).map(([where, id]) => [id, where.slice('scenes/'.length)]))
	global.fetch = jest.fn(async (url) => {
		requested.push(url)
		if (url.includes('/api/files/find')) {
			const where = new URL(url, 'https://cloud.example.com').searchParams.get('path')
			return IDS[where]
				? { ok: true, status: 200, json: async () => ({ id: IDS[where] }) }
				: { ok: false, status: 404, json: async () => ({}) }
		}
		// A folder's files, as the server lists them; images are looked for this way
		if (url.includes('/api/files/list')) {
			const folder = new URL(url, 'https://cloud.example.com').searchParams.get('folder') ?? ''
			const files = Object.entries(IDS)
				.filter(([where]) => where.slice(0, where.lastIndexOf('/')) === folder)
				.map(([where, id]) => ({ id, name: where.split('/').pop() }))
			return { ok: true, status: 200, json: async () => ({ files, folders: [] }) }
		}
		if (url.includes('/public/file/') && url.includes('/dep/')) {
			const name = decodeURIComponent(url.split('/').pop())
			return publicDeps[name] ? answer(publicDeps[name]) : { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) }
		}
		const id = Number(url.split('/').pop())
		if ((url.includes('/api/file/') || url.includes('/public/file/')) && (byId[id] || MODELS[id])) {
			return answer(byId[id] ?? MODELS[id])
		}
		return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) }
	})
}

/**
 * Import the helpers with the public-share initial state present or absent.
 *
 * @param {object|null} state - share context, or null for an authenticated page
 * @return {Promise<object>} freshly imported module
 */
async function loadHelpers(state) {
	document.body.replaceChildren()
	if (state !== null) {
		const el = document.createElement('input')
		el.type = 'hidden'
		el.id = 'initial-state-threedviewer-publicShare'
		el.value = btoa(JSON.stringify(state))
		document.body.appendChild(el)
	}
	jest.resetModules()
	const share = await import('../../../src/composables/usePublicShare.js')
	share.__resetPublicShareContext()

	return import('../../../src/loaders/multiFileHelpers.js')
}

const listings = () => requested.filter((u) => u.includes('/api/files/list')).map((u) => new URL(u, 'https://cloud.example.com').searchParams.get('folder'))
const finds = () => requested.filter((u) => u.includes('/api/files/find')).map((u) => new URL(u, 'https://cloud.example.com').searchParams.get('path'))

describe('a loose USD stage, signed in', () => {
	it.each(['usda', 'usdc', 'usd'])('a .%s is loaded with the files it names', async (extension) => {
		serveAssembly()
		const { loadModelWithDependencies } = await loadHelpers(null)

		const result = await loadModelWithDependencies(70, `scenes/assembly.${extension}`, extension, 'scenes')

		expect(result.dependencies.map((file) => [file._relativePath, file._usdKeys])).toEqual([
			['parts/bolt.usdc', ['parts/bolt.usdc']],
			['parts/nut.usda', ['parts/nut.usda']],
			['textures/checker.png', ['textures/checker.png']],
		])
		expect(result.missingFiles).toEqual([])
		expect(result.skippedFiles).toEqual([])
		// Each where the stage says, never a path with `..`, nor the sub-layer three does not read
		expect(finds()).toEqual(['scenes/parts/bolt.usdc', 'scenes/parts/nut.usda'])
		expect(listings()).toEqual(['scenes/textures'])
	})

	it('says which files the cap kept it from looking for, apart from those it could not find', async () => {
		serveAssembly()
		const { MAX_USD_FILES } = await import('../../../src/loaders/usdCompanions.js')
		const many = Array.from({ length: MAX_USD_FILES + 3 }, (_, i) => `@./t${i}.png@`).join(', ')
		const stage = new TextEncoder().encode(`#usda 1.0\ndef Xform "A" (\n    prepend references = [${many}]\n)\n{\n}\n`)
		const served = global.fetch
		global.fetch = jest.fn(async (url) => (url.endsWith('/api/file/90')
			? { ok: true, status: 200, statusText: 'OK', headers: { get: () => 'application/octet-stream' }, arrayBuffer: async () => stage.buffer }
			: served(url)))
		const { loadModelWithDependencies } = await loadHelpers(null)

		const result = await loadModelWithDependencies(90, 'scenes/many.usda', 'usda', 'scenes')

		expect(result.missingFiles).toHaveLength(MAX_USD_FILES)
		expect(result.skippedFiles).toEqual([0, 1, 2].map((i) => `./t${MAX_USD_FILES + i}.png`))
	})

	it('downloads a file the stage names under two paths once, packing it under each', async () => {
		serveAssembly()
		// Written on Windows, where the two are one file; the lookup ignores case as Windows does
		const stage = new TextEncoder().encode('#usda 1.0\ndef Xform "A" (\n    prepend references = [@./textures/checker.png@, @./textures/Checker.PNG@]\n)\n{\n}\n')
		const served = global.fetch
		global.fetch = jest.fn(async (url) => (url.endsWith('/api/file/90')
			? { ok: true, status: 200, statusText: 'OK', headers: { get: () => 'application/octet-stream' }, arrayBuffer: async () => stage.buffer }
			: served(url)))
		const { loadModelWithDependencies } = await loadHelpers(null)

		const result = await loadModelWithDependencies(90, 'scenes/twice.usda', 'usda', 'scenes')

		expect(requested.filter((url) => url.endsWith('/api/file/73'))).toHaveLength(1)
		expect(result.dependencies.map((file) => [file.name, file._relativePath, file._usdKeys])).toEqual([
			['checker.png', 'textures/checker.png', ['textures/checker.png']],
			['Checker.PNG', 'textures/Checker.PNG', ['textures/Checker.PNG']],
		])
		const { bytesOf } = await import('../../../src/loaders/usdCompanions.js')
		const [one, other] = await Promise.all(result.dependencies.map(bytesOf))
		expect(other).toEqual(one)
		expect(one.byteLength).toBe(fs.statSync(path.join(ASSEMBLY, 'textures', 'checker.png')).size)
	})

	it('says which files it could not find', async () => {
		serveAssembly()
		delete IDS['scenes/textures/checker.png']
		try {
			const { loadModelWithDependencies } = await loadHelpers(null)

			const result = await loadModelWithDependencies(70, 'scenes/assembly.usda', 'usda', 'scenes')

			expect(result.dependencies.map((file) => file._relativePath)).toEqual(['parts/bolt.usdc', 'parts/nut.usda'])
			expect(result.missingFiles).toEqual(['../textures/checker.png'])
			// Where the layer says, then by its name beside the model
			expect(listings().slice(0, 2)).toEqual(['scenes/textures', 'scenes'])
		} finally {
			IDS['scenes/textures/checker.png'] = 73
		}
	})
})

describe('a loose USD stage on a public share', () => {
	const SHARE = { token: 'Ed96SnZ8K4PW4dx', fileId: 80, isSingleFile: true }
	const deps = () => requested.filter((url) => url.includes('/dep/')).map((url) => decodeURIComponent(url.split('/').pop()))

	it('is loaded with the texture it names, asked for by its name', async () => {
		serveAssembly()
		const { loadModelWithDependencies } = await loadHelpers(SHARE)

		const result = await loadModelWithDependencies(80, 'crate.usdc', 'usdc', '')

		expect(result.dependencies.map((file) => [file.name, file._usdKeys])).toEqual([['checker.png', ['textures/checker.png']]])
		expect(result.missingFiles).toEqual([])
		expect(deps()).toEqual(['checker.png'])
		expect(requested.filter((url) => url.includes('/api/'))).toEqual([])
	})

	it('never asks for a layer it references, which the server does not serve, and says it is missing', async () => {
		serveAssembly()
		const { loadModelWithDependencies } = await loadHelpers({ ...SHARE, fileId: 70 })

		const result = await loadModelWithDependencies(70, 'assembly.usda', 'usda', '')

		expect(result.dependencies).toEqual([])
		expect(result.missingFiles).toEqual(['./parts/bolt.usdc', 'parts/nut.usda'])
		expect(requested).toHaveLength(1)
		expect(requested[0]).toContain('/public/file/Ed96SnZ8K4PW4dx/70')
	})

	it('asks once for a texture named from two folders, and packs it under each path', async () => {
		serveAssembly()
		const stage = new TextEncoder().encode('#usda 1.0\ndef Xform "A" (\n    prepend references = [@./textures/checker.png@, @./maps/checker.png@]\n)\n{\n}\n')
		const served = global.fetch
		global.fetch = jest.fn(async (url) => {
			if (url.endsWith(`/public/file/${SHARE.token}/91`)) {
				requested.push(url)
				return { ok: true, status: 200, statusText: 'OK', headers: { get: () => 'application/octet-stream' }, arrayBuffer: async () => stage.buffer }
			}
			return served(url)
		})
		const { loadModelWithDependencies } = await loadHelpers({ ...SHARE, fileId: 91 })

		const result = await loadModelWithDependencies(91, 'twice.usda', 'usda', '')

		expect(deps()).toEqual(['checker.png'])
		expect(result.dependencies.map((file) => [file._relativePath, file._usdKeys])).toEqual([
			['textures/checker.png', ['textures/checker.png']],
			['maps/checker.png', ['maps/checker.png']],
		])
	})

	it('asks for a texture that is not there once, and says it is missing', async () => {
		serveAssembly()
		const served = publicDeps
		publicDeps = {}
		try {
			const { loadModelWithDependencies } = await loadHelpers(SHARE)

			const result = await loadModelWithDependencies(80, 'crate.usdc', 'usdc', '')

			expect(result.dependencies).toEqual([])
			expect(result.missingFiles).toEqual(['textures/checker.png'])
			expect(deps()).toEqual(['checker.png'])
		} finally {
			publicDeps = served
		}
	})
})
