const mockShare = jest.fn(() => null)
jest.mock('../../../src/composables/usePublicShare.js', () => ({ getPublicShareContext: () => mockShare() }))
jest.mock('@nextcloud/auth', () => ({ getCurrentUser: () => ({ uid: 'alice' }) }))
jest.mock('../../../src/utils/davFiles.js', () => ({
	userFilesUrl: (user, path) => `dav/${user}/${path}`,
	publicFilesUrl: (token, path) => `public/${token}/${path}`,
}))

import { fetchScadDependencies } from '../../../src/openscad/fetchCompanions.js'

beforeEach(() => {
	global.fetch = jest.fn(async (url) => ({ ok: url.endsWith('a.scad'), blob: async () => new Blob(['x']) }))
})
afterEach(() => { delete global.fetch })

it('reads them from the design\'s folder and those above it, and no higher than the user\'s files', async () => {
	const { found, missing } = await fetchScadDependencies('use <../lib/a.scad>\nuse <../../../out/a.scad>\nimport("b.stl");', '/models/boxes')
	expect(fetch.mock.calls.map(([url]) => url)).toEqual(['dav/alice/models/lib/a.scad', 'dav/alice/models/boxes/b.stl'])
	expect(found.map((file) => [file.name, file._relativePath])).toEqual([['a.scad', '../lib/a.scad']])
	expect(missing).toEqual([])
})

it.each([
	['a link to the design alone', { token: 'tok', fileId: 7, isSingleFile: true }],
	['an embed', { token: 'tok', fileId: 7, isSingleFile: false, embed: { shareUrl: 'https://cloud.example/s/tok' } }],
	['a link that does not say what it shares', { token: 'tok', fileId: 7 }],
])('asks for nothing on %s, which shares nothing beside it', async (_, share) => {
	mockShare.mockReturnValueOnce(share)
	expect(await fetchScadDependencies('use <a.scad>', '')).toEqual({ found: [], missing: [], skipped: [] })
	expect(fetch).not.toHaveBeenCalled()
})

it('reads them from the folder a public link shares, and from nowhere above it', async () => {
	mockShare.mockReturnValueOnce({ token: 'tok', fileId: null, isSingleFile: false })
	const { found } = await fetchScadDependencies('use <../lib/a.scad>\nuse <../../a.scad>\nimport("b.stl");', '/boxes')
	expect(fetch.mock.calls.map(([url]) => url)).toEqual(['public/tok/lib/a.scad', 'public/tok/boxes/b.stl'])
	expect(found.map((file) => [file.name, file._relativePath])).toEqual([['a.scad', '../lib/a.scad']])
})
