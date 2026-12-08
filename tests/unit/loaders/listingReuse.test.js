/**
 * A model's textures are looked for by name, in parallel: each lists the model's folder, then
 * its subfolders one by one until it is found. Every lookup listed them again, so an OBJ with
 * six textures in a `textures` folder listed its folder six times, and each subfolder before
 * `textures` six times. While a model's files are fetched, a folder is listed once.
 */

jest.mock('@nextcloud/router', () => ({
	generateUrl: (p) => `/index.php${p}`,
	imagePath: (app, p) => `/apps/${app}/img/${p}`,
	generateOcsUrl: (p) => `/ocs/v2.php/${p}`,
}))

jest.mock('../../../src/utils/dependencyCache.js', () => ({
	getCached: jest.fn(),
	setCached: jest.fn(),
	generateCacheKey: jest.fn(),
	isCacheAvailable: () => false,
}))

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

const TEXTURES = ['wood', 'metal', 'glass', 'stone', 'cloth', 'paint'].map((name) => `${name}.png`)
const OBJ = 'mtllib chair.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
const MTL = `newmtl M\n${TEXTURES.map((name, i) => `${i === 0 ? 'map_Kd' : 'map_Ks'} ${name}`).join('\n')}\n`

/** @type {string[]} */
let requested

/** /models: chair.obj and chair.mtl; the textures in models/textures, after models/backup */
function serve() {
	requested = []
	const bodies = { 10: OBJ, 11: MTL, ...Object.fromEntries(TEXTURES.map((name, i) => [20 + i, 'png'])) }
	const lists = {
		models: { files: [{ id: 10, name: 'chair.obj' }, { id: 11, name: 'chair.mtl' }], folders: [{ name: 'backup' }, { name: 'textures' }] },
		'models/backup': { files: [], folders: [] },
		'models/textures': { files: TEXTURES.map((name, i) => ({ id: 20 + i, name })), folders: [] },
	}
	global.fetch = jest.fn(async (url) => {
		requested.push(url)
		const parsed = new URL(url, 'http://localhost')
		if (parsed.pathname.endsWith('/api/files/find')) {
			return parsed.searchParams.get('path') === 'models/chair.mtl'
				? { ok: true, status: 200, json: async () => ({ id: 11 }) }
				: { ok: false, status: 404, statusText: 'Not Found' }
		}
		if (parsed.pathname.endsWith('/api/files/list')) {
			const listing = lists[parsed.searchParams.get('folder') ?? '']
			return listing
				? { ok: true, status: 200, json: async () => listing }
				: { ok: false, status: 404, statusText: 'Not Found' }
		}
		const id = Number(parsed.pathname.split('/').pop())
		if (bodies[id] !== undefined) {
			const bytes = new TextEncoder().encode(bodies[id])
			return { ok: true, status: 200, statusText: 'OK', headers: { get: () => 'application/octet-stream' }, arrayBuffer: async () => bytes.buffer, blob: async () => new Blob([bytes]) }
		}
		return { ok: false, status: 404, statusText: 'Not Found' }
	})
}

const listings = () => requested
	.filter((url) => url.includes('/api/files/list'))
	.map((url) => new URL(url, 'http://localhost').searchParams.get('folder'))

beforeEach(() => {
	jest.resetModules()
})

it('lists each folder once while a model\'s textures are looked for', async () => {
	serve()
	const { loadModelWithDependencies } = await import('../../../src/loaders/multiFileHelpers.js')

	const result = await loadModelWithDependencies(10, 'models/chair.obj', 'obj', 'models')

	expect(result.dependencies.map((file) => file.name).sort()).toEqual(['chair.mtl', ...TEXTURES].sort())
	expect(result.missingFiles).toEqual([])
	expect(listings().sort()).toEqual(['models', 'models/backup', 'models/textures'])
})

it('lists the folders again for the next model, which may find files added since', async () => {
	serve()
	const { loadModelWithDependencies } = await import('../../../src/loaders/multiFileHelpers.js')

	await loadModelWithDependencies(10, 'models/chair.obj', 'obj', 'models')
	await loadModelWithDependencies(10, 'models/chair.obj', 'obj', 'models')

	expect(listings().filter((folder) => folder === 'models')).toHaveLength(2)
})

it('lists again outside a load, as a lookup on its own always has', async () => {
	serve()
	const { getFileIdByPath } = await import('../../../src/loaders/multiFileHelpers.js')

	await getFileIdByPath('models/wood.png')
	await getFileIdByPath('models/metal.png')

	expect(listings().filter((folder) => folder === 'models')).toHaveLength(2)
})
