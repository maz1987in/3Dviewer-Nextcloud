/**
 * Leaving a model, or cancelling it, while the files it names load ends that too: the
 * downloads running are stopped and no other file is asked for. Only the model's own
 * download used to stop, so a textured OBJ went on to fetch every texture its material names.
 */

import { loadModelWithDependencies } from '../../../src/loaders/multiFileHelpers.js'

jest.mock('@nextcloud/router', () => ({
	generateUrl: (p) => `/index.php${p}`,
	generateRemoteUrl: (p) => `https://cloud.example.com/remote.php/${p}`,
	imagePath: (app, p) => `/apps/${app}/img/${p}`,
	generateOcsUrl: (p) => `/ocs/v2.php/${p}`,
}))
jest.mock('@nextcloud/auth', () => ({ getCurrentUser: () => ({ uid: 'alice' }) }))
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

const TEXTURES = Array.from({ length: 12 }, (_, i) => `t${i}.png`)
const COMPANIONS = ['chair.mtl', 'part.usda', 'part.scad', ...TEXTURES]
const MODEL_ID = 10
const idOf = (name) => 20 + COMPANIONS.indexOf(name)

const FBX_TEXTURES = TEXTURES.map((name) => `RelativeFilename: "${name}"`).join('\n')

// Each names its first companion, or all of them at once
const MODELS = {
	obj: 'mtllib chair.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
	gltf: JSON.stringify({ images: TEXTURES.map((uri) => ({ uri })) }),
	dae: `<COLLADA>${TEXTURES.map((name) => `<image><init_from>${name}</init_from></image>`).join('')}</COLLADA>`,
	fbx: `; FBX 7.4.0 project file\nObjects:  {\n${FBX_TEXTURES}\n}\n`,
	usda: '#usda 1.0\n(\n    upAxis = "Y"\n)\n\ndef Xform "World"\n{\n    def "Part" (\n        prepend references = @./part.usda@\n    )\n    {\n    }\n}\n',
	scad: 'use <part.scad>\n',
}
const MTL = TEXTURES.map((name) => `newmtl ${name}\nmap_Kd ${name}`).join('\n')

/** @type {{url: string, stopped: boolean, ended: boolean}[]} */
let companionDownloads
/** @type {string[]} */
let requested

/**
 * Serve one model from /models. The companions' downloads stay open until `release` runs or
 * they are aborted, as a slow connection's would.
 *
 * @param {string} extension - Which model
 * @return {{release: function(): void, firstCompanion: Promise<void>}} The gate, and the moment
 *   the first companion is asked for
 */
function serve(extension) {
	requested = []
	companionDownloads = []
	let release
	const gate = new Promise((resolve) => { release = resolve })
	let reached
	const firstCompanion = new Promise((resolve) => { reached = resolve })
	const body = (text) => {
		const bytes = new TextEncoder().encode(text)
		return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes.buffer, blob: async () => new Blob([bytes]) }
	}
	global.fetch = jest.fn((url, { signal } = {}) => new Promise((resolve, reject) => {
		const aborted = () => reject(new DOMException('Aborted', 'AbortError'))
		if (signal?.aborted) {
			aborted()
			return
		}
		requested.push(url)
		const parsed = new URL(url, 'http://localhost')
		if (parsed.pathname.endsWith('/api/files/find')) {
			const name = parsed.searchParams.get('path').split('/').pop()
			resolve({ ok: true, status: 200, json: async () => ({ id: idOf(name) }) })
		} else if (parsed.pathname.endsWith('/api/files/list')) {
			resolve({ ok: true, status: 200, json: async () => ({ files: COMPANIONS.map((name) => ({ id: idOf(name), name })), folders: [] }) })
		} else if (parsed.pathname.endsWith(`/api/file/${MODEL_ID}`)) {
			resolve(body(MODELS[extension]))
		} else {
			const download = { url, stopped: false, ended: false }
			companionDownloads.push(download)
			signal?.addEventListener('abort', () => { download.stopped = true; aborted() })
			gate.then(() => {
				download.ended = true
				resolve(body(url.endsWith(`/${idOf('chair.mtl')}`) ? MTL : ''))
			})
			reached()
		}
	}))
	return { release, firstCompanion }
}

it.each(Object.keys(MODELS))('stops fetching the files an .%s names', async (extension) => {
	const { release, firstCompanion } = serve(extension)
	const controller = new AbortController()
	const load = loadModelWithDependencies(MODEL_ID, `/models/chair.${extension}`, extension, '/models', { signal: controller.signal })
	const outcome = load.then(() => 'loaded', (error) => error.name)
	await firstCompanion
	// Let the others that go out with it be asked for too
	await new Promise((resolve) => setTimeout(resolve, 20))
	const before = requested.length

	controller.abort()
	release()

	expect(await outcome).toBe('AbortError')
	expect(companionDownloads.every(({ stopped }) => stopped)).toBe(true)
	expect(requested.slice(before)).toEqual([])
})

it('asks for no texture when it ends while they are being looked for', async () => {
	const { release } = serve('gltf')
	const answer = global.fetch
	const controller = new AbortController()
	global.fetch = jest.fn((url, options) => {
		const response = answer(url, options)
		if (url.includes('/api/files/list')) {
			controller.abort()
		}
		return response
	})

	await expect(loadModelWithDependencies(MODEL_ID, '/models/chair.gltf', 'gltf', '/models', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
	release()

	expect(companionDownloads).toEqual([])
})

it('fetches them all when nothing ends the load', async () => {
	const { release } = serve('obj')
	release()

	const { dependencies, missingFiles } = await loadModelWithDependencies(MODEL_ID, '/models/chair.obj', 'obj', '/models', { signal: new AbortController().signal })

	expect(dependencies.map(({ name }) => name).sort()).toEqual(['chair.mtl', ...TEXTURES].sort())
	expect(missingFiles).toEqual([])
})
