/**
 * @jest-environment node
 */
/**
 * The error box shows the failure the loading caught, and only that one: App toasts what the
 * box does not show, so a failure from somewhere else is not hidden behind an older box.
 */
import { useModelLoading } from '../../../src/composables/useModelLoading.js'
import { loadModelByExtension } from '../../../src/loaders/registry.js'

jest.mock('../../../src/loaders/registry.js', () => ({
	loadModelByExtension: jest.fn(),
	isSupportedExtension: () => true,
}))
jest.mock('../../../src/composables/usePublicShare.js', () => ({ buildFileUrl: (id) => `http://localhost/file/${id}` }))

beforeEach(() => {
	global.fetch = jest.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } }))
})

test('the box shows the failure the loading caught', async () => {
	const failure = new Error('No geometry')
	loadModelByExtension.mockRejectedValue(failure)
	const loading = useModelLoading()

	const thrown = await loading.loadModelFromFileId(1, 'cube.stl', {}).catch(error => error)

	expect(thrown).toBe(failure)
	expect(loading.showsError(thrown)).toBe(true)
})

test('a later failure from elsewhere is not the one the box shows', async () => {
	loadModelByExtension.mockRejectedValue(new Error('No geometry'))
	const loading = useModelLoading()
	await loading.loadModelFromFileId(1, 'cube.stl', {}).catch(() => {})

	expect(loading.showsError(new URIError('URI malformed'))).toBe(false)
	expect(loading.showsError(null)).toBe(false)
})

test('a retry that fails after the loading returned leaves the box to what the loading caught', async () => {
	loadModelByExtension.mockResolvedValue({ object3D: { userData: {}, children: [] } })
	const loading = useModelLoading()
	const afterwards = new Error('Spark could not attach')

	await expect(loading.retryLoad(async () => {
		await loading.loadModelFromFileId(1, 'cube.stl', {})
		throw afterwards
	})).rejects.toBe(afterwards)

	// App toasts it; the box would only repeat it
	expect(loading.hasError.value).toBe(false)
})

test('the box offers Retry only where loading again could help', async () => {
	const loading = useModelLoading()

	loading.handleLoadError(Object.assign(new Error('No geometry was found in this STL file.'), { type: 'empty' }), 'cube.stl')
	expect(loading.canRetry.value).toBe(false)

	loading.handleLoadError(Object.assign(new Error('Network down'), { type: 'network' }), 'cube.stl')
	expect(loading.canRetry.value).toBe(true)
})
