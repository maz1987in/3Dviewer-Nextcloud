const mockPublic = jest.fn(() => false)
jest.mock('../../../src/composables/usePublicShare.js', () => ({ isPublicShare: () => mockPublic() }))
jest.mock('@nextcloud/auth', () => ({ getCurrentUser: () => ({ uid: 'alice' }) }))
jest.mock('../../../src/utils/davFiles.js', () => ({ userFilesUrl: (user, path) => `dav/${user}/${path}` }))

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

it('asks for nothing on a public link', async () => {
	mockPublic.mockReturnValueOnce(true)
	expect(await fetchScadDependencies('use <a.scad>', '')).toEqual({ found: [], missing: [], skipped: [] })
	expect(fetch).not.toHaveBeenCalled()
})
