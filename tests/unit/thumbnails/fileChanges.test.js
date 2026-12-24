import { emit } from '@nextcloud/event-bus'
import { bareEtag, watchFileVersions } from '../../../src/thumbnails/fileChanges.js'

/**
 * @param {number} fileid - File id
 * @param {string} etag - Its version, as WebDAV gives it
 * @return {object} What the Files app hands its listeners for a file
 */
const node = (fileid, etag) => ({ fileid, basename: `${fileid}.stl`, attributes: { etag: etag.replaceAll('"', ''), getetag: etag, favorite: 0 } })

const onVersions = jest.fn()
beforeAll(() => watchFileVersions(onVersions))
beforeEach(() => onVersions.mockClear())

test('an upload over a file reports its new version, without the quotes', () => {
	emit('files:node:created', node(1, '"aaa"'))
	emit('files:node:created', node(1, '"bbb"'))

	expect(onVersions.mock.calls).toEqual([
		[new Map([[1, 'aaa']]), new Set(['1.stl'])],
		[new Map([[1, 'bbb']]), new Set(['1.stl'])],
	])
})

test('a change that is not of the content is not reported', () => {
	emit('files:node:updated', node(2, '"aaa"'))
	onVersions.mockClear()

	emit('files:node:updated', { ...node(2, '"aaa"'), attributes: { etag: 'aaa', favorite: 1 } })
	expect(onVersions).not.toHaveBeenCalled()
})

test('a list fetched again reports the files that changed in it, once', () => {
	const contents = [node(3, '"a"'), node(4, '"a"')]
	emit('files:list:updated', { contents })
	onVersions.mockClear()

	const again = [node(3, '"a"'), node(4, '"b"')]
	emit('files:list:updated', { contents: again })
	emit('files:list:updated', { contents: again })
	expect(onVersions.mock.calls).toEqual([[new Map([[4, 'b']]), new Set(['4.stl'])]])
})

test('files without an id or a version are left out', () => {
	emit('files:node:created', { attributes: {} })
	emit('files:node:created', undefined)
	emit('files:list:updated', {})
	expect(onVersions).not.toHaveBeenCalled()
})

test('reads an ETag whichever way it is quoted', () => {
	expect(bareEtag('"abc"')).toBe('abc')
	expect(bareEtag('&quot;abc&quot;')).toBe('abc')
	expect(bareEtag('abc')).toBe('abc')
	expect(bareEtag(null)).toBe('')
})
