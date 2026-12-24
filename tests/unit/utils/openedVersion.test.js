/**
 * What Files' Versions tab hands the viewer is a version, not a file: these pin how one is
 * told from a file, and how its name and folder are learned.
 */

jest.mock('../../../src/thumbnails/thumbnailApi.js', () => ({ fetchStatus: jest.fn() }))

import { fetchStatus } from '../../../src/thumbnails/thumbnailApi.js'
import { downloadVersion, nameFromDisposition, versionOf } from '../../../src/utils/openedVersion.js'

const URL_36 = 'https://cloud.test/nc/remote.php/dav/versions/alice/versions/123/1766000000'

describe('versionOf', () => {
	it.each([
		['the address Nextcloud 33 to 35 give', { source: URL_36, davPath: '', filename: '/versions/alice/versions/123/1766000000' }],
		['the address of a node on 36', { davPath: URL_36, filename: '/1766000000' }],
	])('takes a version from %s', (_, file) => {
		expect(versionOf(file)).toEqual({ fileId: 123, url: URL_36 })
	})

	it('makes the address from the path alone', () => {
		expect(versionOf({ filename: '/versions/a user/versions/123/1766000000' }).url).toMatch(/\/remote\.php\/dav\/versions\/a%20user\/versions\/123\/1766000000$/)
	})

	it.each([
		{ davPath: 'https://cloud.test/remote.php/dav/files/alice/versions/a/versions/1/2', filename: '/versions/a/versions/part.stl' },
		{ davPath: '', filename: 'part.stl' },
		{},
	])('leaves a file alone: %j', (file) => {
		expect(versionOf(file)).toBeNull()
	})
})

describe('nameFromDisposition', () => {
	it.each([
		['attachment; filename*=UTF-8\'\'Halter%20f%C3%BCr.stl; filename="Halter%20f%C3%BCr.stl"', 'Halter für.stl'],
		// Chrome on Android gets the plain name only
		['attachment; filename="part 1.stl"', 'part 1.stl'],
		['attachment; filename="100%.stl"', '100%.stl'],
		[null, ''],
	])('%s', (header, name) => {
		expect(nameFromDisposition(header)).toBe(name)
	})
})

describe('downloadVersion', () => {
	const answer = (name, status = 200) => ({ ok: status === 200, status, statusText: '', headers: new Headers({ 'content-disposition': `attachment; filename="${name}"` }) })
	const realFetch = global.fetch
	afterEach(() => {
		global.fetch = realFetch
		jest.clearAllMocks()
	})

	it('needs only the name of a model in one file', async () => {
		global.fetch = jest.fn().mockResolvedValue(answer('part.stl'))
		expect((await downloadVersion({ fileId: 123, url: URL_36 })).path).toBe('part.stl')
		expect(fetchStatus).not.toHaveBeenCalled()
	})

	it('asks for the folder of a model that names other files', async () => {
		global.fetch = jest.fn().mockResolvedValue(answer('part.obj'))
		fetchStatus.mockResolvedValue(new Map([[123, { dir: '/Models/Parts' }]]))
		expect((await downloadVersion({ fileId: 123, url: URL_36 })).path).toBe('/Models/Parts/part.obj')

		fetchStatus.mockResolvedValue(new Map([[123, { dir: '/' }]]))
		expect((await downloadVersion({ fileId: 123, url: URL_36 })).path).toBe('/part.obj')
	})

	it('says when the version is gone', async () => {
		global.fetch = jest.fn().mockResolvedValue(answer('', 404))
		await expect(downloadVersion({ fileId: 123, url: URL_36 })).rejects.toMatchObject({ message: 'This file could not be found.' })
	})
})
