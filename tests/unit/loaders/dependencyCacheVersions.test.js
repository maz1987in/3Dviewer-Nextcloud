/**
 * @jest-environment node
 */
/**
 * A material, texture or buffer kept in the browser is used only while the file on the
 * server is the one that was kept. Overwritten by the sync client it keeps its id and its
 * name, and it used to be shown as it was for up to a week.
 */
import { FakeKeyRange, fakeIndexedDB } from '../helpers/fakeIndexedDB.js'

jest.mock('@nextcloud/router', () => ({
	generateUrl: (p) => `/index.php${p}`,
	imagePath: (app, p) => `/apps/${app}/img/${p}`,
	generateOcsUrl: (p) => `/ocs/v2.php/${p}`,
}))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const OBJ = 'mtllib chair.mtl\nv 0 0 0\n'

let entries
let files
let downloads
let share
let cache
let helpers

beforeEach(async () => {
	jest.resetModules()
	entries = new Map()
	global.indexedDB = fakeIndexedDB(entries)
	global.window = { indexedDB: global.indexedDB, IDBKeyRange: FakeKeyRange }
	share = false
	jest.doMock('../../../src/composables/usePublicShare.js', () => ({
		buildFileUrl: (id) => `/file/${id}`,
		buildPublicDepUrl: (id, name) => (share ? `/public/dep/${name}` : null),
		isPublicShare: () => share,
	}))
	files = {
		'chair.mtl': { id: 7, name: 'chair.mtl', mtime: 1000, size: 20, body: 'map_Kd wood.png' },
		'wood.png': { id: 8, name: 'wood.png', mtime: 1000, size: 5, body: 'oak' },
	}
	downloads = []
	global.fetch = jest.fn(async (url) => {
		const { pathname, searchParams } = new URL(url, 'http://localhost')
		const about = ({ body, ...file }) => file
		if (pathname.endsWith('/api/files/find')) {
			const file = files[searchParams.get('path').split('/').pop()]
			return file ? { ok: true, json: async () => about(file) } : { ok: false, status: 404 }
		}
		if (pathname.endsWith('/api/files/list')) {
			return { ok: true, json: async () => ({ files: Object.values(files).map(about), folders: [] }) }
		}
		const file = Object.values(files).find(({ id, name }) => pathname === `/file/${id}` || pathname === `/public/dep/${name}`)
		downloads.push(file.name)
		const bytes = new TextEncoder().encode(file.body)
		return { ok: true, headers: { get: () => null }, arrayBuffer: async () => bytes.buffer }
	})
	cache = await import('../../../src/utils/dependencyCache.js')
	helpers = await import('../../../src/loaders/multiFileHelpers.js')
	await cache.initCache()
})

/** Open the model: what each of its files holds, and what was downloaded for it */
async function open() {
	downloads = []
	const { found } = await helpers.fetchObjDependencies(OBJ, 'chair.obj', 1, '/models')
	return { texts: await Promise.all(found.map((file) => file.text())), downloads }
}

test('files that did not change are downloaded once', async () => {
	expect((await open()).downloads).toEqual(['chair.mtl', 'wood.png'])
	expect(await open()).toEqual({ texts: ['map_Kd wood.png', 'oak'], downloads: [] })
})

test('a file overwritten under its own name is downloaded again, and only it', async () => {
	await open()
	files['wood.png'] = { ...files['wood.png'], mtime: 1060, body: 'ash' }

	expect(await open()).toEqual({ texts: ['map_Kd wood.png', 'ash'], downloads: ['wood.png'] })
	expect((await open()).downloads).toEqual([])
	// In the old one's place, not beside it
	expect(entries.size).toBe(2)
})

test('so is one whose size alone changed, as a sync client may keep the date', async () => {
	await open()
	files['chair.mtl'] = { ...files['chair.mtl'], size: 25, body: 'map_Kd wood.png\nNs 10' }

	expect((await open()).texts[0]).toContain('Ns 10')
})

test('on a public link, where no version is known, nothing is kept', async () => {
	share = true
	await open()

	expect((await open()).downloads).toEqual(['chair.mtl', 'wood.png'])
	expect(entries.size).toBe(0)
})

test('what was kept without a version is dropped when the viewer starts', async () => {
	entries.set('dep_7_chair.mtl', { cacheKey: 'dep_7_chair.mtl', size: 4, expiresAt: Date.now() + 1e8 })
	const kept = cache.generateCacheKey(8, 'wood.png')
	entries.set(kept, { cacheKey: kept, size: 4, version: '1000-5', expiresAt: Date.now() + 1e8 })

	await cache.clearExpired()

	expect([...entries.keys()]).toEqual([kept])
	// Without reading either: a full cache is 100 MB
	expect(global.indexedDB.reads.values).toBe(0)
})
