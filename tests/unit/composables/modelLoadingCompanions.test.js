/**
 * @jest-environment node
 */
/**
 * A model that names other files, such as an OBJ, says how far its download is, and stops
 * when it is cancelled, as an STL does. It showed an empty bar for the whole of it, and went
 * on downloading after a cancel: the model, then its materials, then their textures.
 */
import { useModelLoading } from '../../../src/composables/useModelLoading.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'

jest.mock('@nextcloud/router', () => ({
	generateUrl: (p) => p,
	imagePath: (app, p) => `/apps/${app}/img/${p}`,
	generateOcsUrl: (p) => p,
}))
jest.mock('../../../src/loaders/registry.js', () => ({
	loadModelByExtension: jest.fn(async () => ({ object3D: { userData: {}, children: [] } })),
	isSupportedExtension: () => true,
}))
jest.mock('../../../src/composables/usePublicShare.js', () => ({
	buildFileUrl: (id) => `/file/${id}`,
	buildPublicDepUrl: () => null,
	isPublicShare: () => false,
}))
jest.mock('../../../src/utils/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }))

const encode = (text) => new TextEncoder().encode(text)
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

/** The downloads asked for, by path, each with the way to send its bytes */
let sent
const IDS = { 'big.mtl': 2, 'wood.png': 3, 'big.bin': 4 }

/** A server that sends only what the test tells it to, and drops a download that is aborted */
function serve(length = {}) {
	sent = {}
	global.fetch = jest.fn(async (url, { signal } = {}) => {
		if (signal?.aborted) {
			throw new DOMException('Aborted', 'AbortError')
		}
		const { pathname, searchParams } = new URL(url, 'http://localhost')
		if (pathname.endsWith('/api/files/find')) {
			return Response.json({ id: IDS[searchParams.get('path').split('/').pop()], mtime: 1, size: 1 })
		}
		if (pathname.endsWith('/api/files/list')) {
			return Response.json({ files: Object.entries(IDS).map(([name, id]) => ({ id, name })), folders: [] })
		}
		const headers = length[pathname] ? { 'content-length': String(length[pathname]) } : {}
		return new Response(new ReadableStream({
			start(controller) {
				sent[pathname] = {
					signal,
					push: (text) => controller.enqueue(encode(text)),
					end: () => controller.close(),
				}
				signal?.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')))
			},
		}), { headers })
	})
}

const OBJ = 'mtllib big.mtl\nv 0 0 0\n'

beforeEach(() => jest.clearAllMocks())

test('an OBJ says how much of it has arrived, and then how much of the files it uses', async () => {
	serve({ '/file/1': OBJ.length })
	const loading = useModelLoading()
	const load = loading.loadModelFromFileId(1, 'big.obj', { dirPath: '/models' })
	await settle()

	sent['/file/1'].push(OBJ.slice(0, 10))
	await settle()
	expect(loading.progress.value).toMatchObject({ loaded: 10, total: OBJ.length, message: 'Downloading model…' })
	expect(loading.progressPercentage.value).toBe(Math.round(1000 / OBJ.length))

	sent['/file/1'].push(OBJ.slice(10))
	sent['/file/1'].end()
	await settle()
	sent['/file/2'].push('map_Kd wood.png')
	await settle()
	expect(loading.progress.value.message).toBe('Loading the files the model uses… 15 B')
	sent['/file/2'].end()
	await settle()
	sent['/file/3'].push('oak')
	await settle()
	expect(loading.progress.value.message).toBe('Loading the files the model uses… 18 B')
	sent['/file/3'].end()

	const { missingFiles } = await load
	expect(missingFiles).toEqual([])
	const [, body, { additionalFiles }] = loadModelByExtension.mock.calls[0]
	expect(new TextDecoder().decode(body)).toBe(OBJ)
	expect(additionalFiles.map(({ name }) => name)).toEqual(['big.mtl', 'wood.png'])
})

test('a model the server sends no length for, or a shorter one, arrives whole', async () => {
	serve({ '/file/1': 5 })
	const load = useModelLoading().loadModelFromFileId(1, 'big.obj', {})
	await settle()
	sent['/file/1'].push('v 0 0 0\n')
	sent['/file/1'].push('v 1 0 0\n')
	sent['/file/1'].end()
	await load

	expect(new TextDecoder().decode(loadModelByExtension.mock.calls[0][1])).toBe('v 0 0 0\nv 1 0 0\n')
})

test('cancelled, the download of the model stops, and nothing else is asked for', async () => {
	serve({ '/file/1': 1000 })
	const loading = useModelLoading()
	const load = loading.loadModelFromFileId(1, 'big.obj', { dirPath: '/models' })
	await settle()
	sent['/file/1'].push(OBJ)
	await settle()

	loading.cancelLoad()

	await expect(load).rejects.toMatchObject({ name: 'AbortError' })
	expect(sent['/file/1'].signal.aborted).toBe(true)
	expect(global.fetch).toHaveBeenCalledTimes(1)
	expect(loading.progress.value.loaded).toBe(0)
	expect(loading.hasError.value).toBe(false)
	expect(loadModelByExtension).not.toHaveBeenCalled()
})

test.each([
	['an OBJ', 'big.obj', OBJ, '/file/2'],
	['a glTF', 'big.gltf', '{"buffers":[{"uri":"big.bin"}],"images":[{"uri":"wood.png"}]}', '/file/4'],
	['a COLLADA file', 'big.dae', '<image><init_from>wood.png</init_from></image>', '/file/3'],
	['a USD stage', 'big.usda', '#usda 1.0\n\ndef Shader "t"\n{\n    asset inputs:file = @wood.png@\n}\n', '/file/3'],
])('%s cancelled while its files arrive: their download stops too', async (kind, name, text, companion) => {
	serve()
	const loading = useModelLoading()
	const load = loading.loadModelFromFileId(1, name, { dirPath: '/models' })
	await settle()
	sent['/file/1'].push(text)
	sent['/file/1'].end()
	await settle()
	expect(sent[companion]).toBeDefined()
	const asked = global.fetch.mock.calls.length

	loading.cancelLoad()

	await expect(load).rejects.toMatchObject({ name: 'AbortError' })
	expect(sent[companion].signal.aborted).toBe(true)
	await settle()
	expect(global.fetch).toHaveBeenCalledTimes(asked)
	expect(loadModelByExtension).not.toHaveBeenCalled()
})

test('cancelling one load leaves the folder listing another shares with it', async () => {
	serve()
	let answer
	const list = new Promise((resolve) => { answer = resolve })
	const serveFile = global.fetch
	global.fetch = jest.fn((url, options) => (String(url).includes('/api/files/list') ? list.then(() => serveFile(url, options)) : serveFile(url, options)))
	const first = useModelLoading()
	const second = useModelLoading()
	const dae = '<image><init_from>wood.png</init_from></image>'
	const cancelled = first.loadModelFromFileId(1, 'big.dae', { dirPath: '/models' })
	const kept = second.loadModelFromFileId(9, 'other.dae', { dirPath: '/models' })
	await settle()
	for (const path of ['/file/1', '/file/9']) {
		sent[path].push(dae)
		sent[path].end()
	}
	await settle()

	first.cancelLoad()
	answer()
	await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
	await settle()
	sent['/file/3'].push('oak')
	sent['/file/3'].end()

	expect((await kept).missingFiles).toEqual([])
	expect(loadModelByExtension).toHaveBeenCalledTimes(1)
})
