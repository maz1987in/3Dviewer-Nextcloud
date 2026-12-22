/**
 * A design's parameter sets, in the JSON file beside it as OpenSCAD keeps them: read on a
 * share and in the user's files, saved only in the user's files, and nothing else in that
 * file lost.
 */
const mockShare = jest.fn(() => null)
const mockCanWrite = jest.fn(async () => true)
const mockCanCreate = jest.fn(async () => true)
jest.mock('../../../src/composables/usePublicShare.js', () => ({ getPublicShareContext: () => mockShare() }))
jest.mock('@nextcloud/auth', () => ({ getCurrentUser: () => ({ uid: 'alice' }) }))
jest.mock('@nextcloud/axios')
jest.mock('../../../src/utils/davFiles.js', () => ({
	userFilesUrl: (user, path) => `dav/${user}${path}`,
	publicFilesUrl: (token, path) => `public/${token}${path}`,
	canWrite: (...args) => mockCanWrite(...args),
	canCreateIn: (...args) => mockCanCreate(...args),
}))

import axios from '@nextcloud/axios'
import { encodeSet, etagOf, NotSetsFile, readParameterSets, readSetsFile, saveParameterSet, setsIn, setsPath, setValues } from '../../../src/openscad/parameterSets.js'

const parameters = [
	{ name: 'width', type: 'number', initial: 10, options: null, min: 1, max: 50 },
	{ name: 'lid', type: 'boolean', initial: true, options: null, min: null, max: null },
	{ name: 'label', type: 'string', initial: 'box', options: null, min: null, max: null, maxLength: 12 },
	{ name: 'size', type: 'vector', initial: [1, 2, 3], options: null, min: null, max: null },
	{ name: 'shape', type: 'number', initial: 4, options: [{ name: 'Square', value: 4 }, { name: 'Hexagon', value: 6 }], min: null, max: null },
]
const place = { dir: '/models/boxes', name: 'Box.scad' }
const file = (sets, rest = {}) => JSON.stringify({ parameterSets: sets, fileFormatVersion: '1', ...rest })

beforeEach(() => {
	jest.clearAllMocks()
	mockShare.mockReturnValue(null)
})
afterEach(() => { delete global.fetch })

it('finds the sets in the file named as the design, beside it', () => {
	expect(setsPath(place)).toBe('/models/boxes/Box.json')
	expect(setsPath({ dir: '', name: 'a.SCAD' })).toBe('/a.json')
	expect(setsPath({ dir: 'lib/', name: 'pin.scad' })).toBe('lib/pin.json')
})

it('reads the sets OpenSCAD writes, in their order, and nothing that is no set', () => {
	expect(setsIn(readSetsFile(file({ Small: { width: '5' }, '': { width: '1' }, Odd: 'x', Large: { width: '40' } }))))
		.toEqual([{ name: 'Small', values: { width: '5' } }, { name: 'Large', values: { width: '40' } }])
	expect(setsIn(readSetsFile('{"fileFormatVersion": "1"}'))).toEqual([])
	for (const text of ['not json', '[]', '"text"', '{"parameterSets": []}']) {
		expect(readSetsFile(text)).toBeNull()
	}
	expect(setsIn(null)).toEqual([])
})

it('takes a set\'s values as OpenSCAD writes them, and leaves out what the design could not have', () => {
	expect(setValues(parameters, { width: '12.5', lid: 'false', label: 'small "one"', size: '[4, 5.5, .5]', shape: '6', gone: '1' }))
		.toEqual({ width: 12.5, lid: false, label: 'small "one"', size: [4, 5.5, 0.5], shape: 6 })
	// Values written as JSON's own, as another tool may
	expect(setValues(parameters, { width: 20, lid: true, size: [1, 1, 1] })).toEqual({ width: 20, lid: true, size: [1, 1, 1] })
	// Held to the limits, as the Customizer holds them
	expect(setValues(parameters, { width: '500' })).toEqual({ width: 50 })
	expect(setValues(parameters, { width: '', lid: 'yes', label: 'much too long here', size: '[1, 2]', shape: '5' })).toEqual({})
	expect(setValues(parameters, { size: '[1, , 3]' })).toEqual({})
	expect(setValues(parameters, { size: '1, 2, 3' })).toEqual({})
})

it('writes every setting in a set, as OpenSCAD does, and reads it back the same', () => {
	const values = { width: 12.5, size: [4, 5, 6] }
	const set = encodeSet(parameters, values)
	expect(set).toEqual({ width: '12.5', lid: 'true', label: 'box', size: '[4, 5, 6]', shape: '4' })
	expect(setValues(parameters, set)).toEqual({ width: 12.5, lid: true, label: 'box', size: [4, 5, 6], shape: 4 })
})

describe('readParameterSets', () => {
	it('reads them in the user\'s files, and may save where the file may be changed', async () => {
		global.fetch = jest.fn(async () => ({ ok: true, text: async () => file({ Small: { width: '5' } }) }))
		await expect(readParameterSets(place)).resolves.toEqual({ sets: [{ name: 'Small', values: { width: '5' } }], canSave: true })
		expect(fetch).toHaveBeenCalledWith('dav/alice/models/boxes/Box.json', { credentials: 'same-origin' })
		expect(mockCanWrite).toHaveBeenCalledWith('alice', '/models/boxes/Box.json')
		mockCanWrite.mockResolvedValueOnce(false)
		await expect(readParameterSets(place)).resolves.toMatchObject({ canSave: false })
	})

	it('may save a first set where the folder takes new files', async () => {
		global.fetch = jest.fn(async () => ({ ok: false, status: 404 }))
		await expect(readParameterSets(place)).resolves.toEqual({ sets: [], canSave: true })
		expect(mockCanCreate).toHaveBeenCalledWith('alice', '/models/boxes')
		mockCanCreate.mockResolvedValueOnce(false)
		await expect(readParameterSets({ dir: '', name: 'a.scad' })).resolves.toEqual({ sets: [], canSave: false })
		expect(mockCanCreate).toHaveBeenLastCalledWith('alice', '/')
	})

	it('never offers to save over a file that holds something else', async () => {
		global.fetch = jest.fn(async () => ({ ok: true, text: async () => '[1, 2, 3]' }))
		await expect(readParameterSets(place)).resolves.toEqual({ sets: [], canSave: false })
		expect(mockCanWrite).not.toHaveBeenCalled()
	})

	it('reads them on a public folder link, and never saves there', async () => {
		mockShare.mockReturnValue({ token: 'tok', isSingleFile: false })
		global.fetch = jest.fn(async () => ({ ok: true, text: async () => file({ Small: { width: '5' } }) }))
		await expect(readParameterSets({ dir: '/boxes', name: 'Box.scad' })).resolves.toEqual({ sets: [{ name: 'Small', values: { width: '5' } }], canSave: false })
		expect(fetch.mock.calls[0][0]).toBe('public/tok/boxes/Box.json')
	})

	it('asks for nothing on a link to the design alone, which shares nothing beside it', async () => {
		mockShare.mockReturnValue({ token: 'tok', isSingleFile: true })
		global.fetch = jest.fn()
		await expect(readParameterSets(place)).resolves.toEqual({ sets: [], canSave: false })
		expect(fetch).not.toHaveBeenCalled()
	})

	it('has none when the file can\'t be read', async () => {
		global.fetch = jest.fn(async () => { throw new Error('offline') })
		await expect(readParameterSets(place)).resolves.toMatchObject({ sets: [] })
	})
})

describe('saveParameterSet', () => {
	const written = () => JSON.parse(axios.put.mock.calls.at(-1)[1])

	it('makes the file when there is none, and never over one made since', async () => {
		axios.get.mockResolvedValue({ status: 404, data: '', headers: {} })
		axios.put.mockResolvedValue({})
		await expect(saveParameterSet(place, 'Small', { width: '5' })).resolves.toEqual([{ name: 'Small', values: { width: '5' } }])
		expect(axios.put.mock.calls[0][0]).toBe('dav/alice/models/boxes/Box.json')
		expect(axios.put.mock.calls[0][2].headers).toMatchObject({ 'If-None-Match': '*', 'Content-Type': 'application/json' })
		expect(written()).toEqual({ parameterSets: { Small: { width: '5' } }, fileFormatVersion: '1' })
	})

	it('adds to the sets there, replaces one of the same name, and keeps all else in the file', async () => {
		axios.get.mockResolvedValue({ status: 200, data: file({ Small: { width: '5' }, Large: { width: '40' } }, { note: 'mine' }), headers: { etag: '"e1"' } })
		axios.put.mockResolvedValue({})
		const sets = await saveParameterSet(place, 'Small', { width: '6' })
		expect(sets.map(({ name }) => name)).toEqual(['Small', 'Large'])
		expect(written()).toEqual({ parameterSets: { Small: { width: '6' }, Large: { width: '40' } }, fileFormatVersion: '1', note: 'mine' })
		expect(axios.put.mock.calls[0][2].headers).toMatchObject({ 'If-Match': '"e1"' })
		// The text as the server sends it, never read as JSON by axios
		expect(axios.get.mock.calls[0][1].transformResponse[0]('{"a": 1}')).toBe('{"a": 1}')
	})

	it('matches on Nextcloud\'s own ETag, which compression leaves as it is', async () => {
		axios.get.mockResolvedValue({ status: 200, data: file({}), headers: { etag: '"e1-gzip"', 'oc-etag': '"e1"' } })
		axios.put.mockResolvedValue({})
		await saveParameterSet(place, 'Small', {})
		expect(axios.put.mock.calls[0][2].headers['If-Match']).toBe('"e1"')
		expect(etagOf({ etag: '"e2-gzip"' })).toBe('"e2"')
		expect(etagOf({ etag: '"e3-br"' })).toBe('"e3"')
		expect(etagOf({ etag: '"e4"' })).toBe('"e4"')
		expect(etagOf({})).toBeNull()
	})

	it('starts over when the file changed since it was read', async () => {
		axios.get
			.mockResolvedValueOnce({ status: 200, data: file({ Small: { width: '5' } }), headers: { etag: '"e1"' } })
			.mockResolvedValueOnce({ status: 200, data: file({ Small: { width: '5' }, Theirs: { width: '9' } }), headers: { etag: '"e2"' } })
		axios.put
			.mockRejectedValueOnce(Object.assign(new Error('Precondition failed'), { response: { status: 412 } }))
			.mockResolvedValueOnce({})
		await saveParameterSet(place, 'Mine', { width: '7' })
		expect(axios.put).toHaveBeenCalledTimes(2)
		expect(axios.put.mock.calls[1][2].headers).toMatchObject({ 'If-Match': '"e2"' })
		expect(Object.keys(written().parameterSets)).toEqual(['Small', 'Theirs', 'Mine'])
	})

	it('gives up after a few tries, and on any other refusal at once', async () => {
		axios.get.mockResolvedValue({ status: 404, data: '', headers: {} })
		axios.put.mockRejectedValue(Object.assign(new Error('Precondition failed'), { response: { status: 412 } }))
		await expect(saveParameterSet(place, 'Small', {}, { attempts: 2 })).rejects.toMatchObject({ response: { status: 412 } })
		expect(axios.put).toHaveBeenCalledTimes(2)
		axios.put.mockReset().mockRejectedValue(Object.assign(new Error('Forbidden'), { response: { status: 403 } }))
		await expect(saveParameterSet(place, 'Small', {})).rejects.toMatchObject({ response: { status: 403 } })
		expect(axios.put).toHaveBeenCalledTimes(1)
	})

	it('writes nothing into a file that holds something else', async () => {
		axios.get.mockResolvedValue({ status: 200, data: '{"parameterSets": "none"}', headers: {} })
		await expect(saveParameterSet(place, 'Small', {})).rejects.toBeInstanceOf(NotSetsFile)
		expect(axios.put).not.toHaveBeenCalled()
	})

	it('saves nothing on a public link', async () => {
		mockShare.mockReturnValue({ token: 'tok', isSingleFile: false })
		await expect(saveParameterSet(place, 'Small', {})).rejects.toThrow()
		expect(axios.get).not.toHaveBeenCalled()
		expect(axios.put).not.toHaveBeenCalled()
	})
})
