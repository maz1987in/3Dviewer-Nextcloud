import axios from '@nextcloud/axios'
import { createNotesApi } from '../../../src/utils/notesApi.js'

jest.mock('@nextcloud/axios')
jest.mock('@nextcloud/router')

beforeEach(() => jest.clearAllMocks())

test('signed in: lists, creates, updates and deletes on the notes route', async () => {
	axios.get.mockResolvedValue({ data: { canEdit: true, notes: [{ id: 1 }], private: [] } })
	axios.post.mockResolvedValue({ data: { id: 2 } })
	axios.patch.mockResolvedValue({ data: { id: 2 } })
	axios.delete.mockResolvedValue({})
	const api = createNotesApi({ fileId: 7 })

	expect(await api.list()).toEqual({ canEdit: true, notes: [{ id: 1 }], private: [] })
	await api.create('annotation', { a: 1 })
	await api.update(2, { b: 1 })
	await api.remove(2)

	expect(axios.get).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7')
	expect(axios.post).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7', { type: 'annotation', payload: { a: 1 } })
	expect(axios.patch).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/2', { payload: { b: 1 } })
	expect(axios.delete).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/2')
})

test('public link: reads the public route and refuses every write', async () => {
	axios.get.mockResolvedValue({ data: { canEdit: false, notes: [{ id: 1 }] } })
	const api = createNotesApi({ fileId: 7, shareToken: 'tok' })

	expect(api.readOnly).toBe(true)
	expect(await api.list()).toEqual({ canEdit: false, notes: [{ id: 1 }], private: [] })
	expect(axios.get).toHaveBeenCalledWith('/ocs/v2.php/apps/threedviewer/public/notes/tok/7', { headers: { 'OCS-APIRequest': 'true' } })
	await expect(api.create('annotation', {})).rejects.toThrow('read-only')
	expect(axios.post).not.toHaveBeenCalled()
})

test('a malformed list response still yields arrays', async () => {
	axios.get.mockResolvedValue({ data: {} })

	expect(await createNotesApi({ fileId: 7 }).list()).toEqual({ canEdit: false, notes: [], private: [] })
})

test('signed in: review calls go to the state, replies and people routes', async () => {
	axios.get.mockResolvedValue({ data: { people: [{ id: 'sara', label: 'Sara' }] } })
	axios.post.mockResolvedValue({ data: { id: 9 } })
	axios.patch.mockResolvedValue({ data: { id: 2, state: 'resolved' } })
	axios.delete.mockResolvedValue({})
	const api = await createNotesApi({ fileId: 7 }).review()

	expect(await api.setState(2, 'resolved')).toEqual({ id: 2, state: 'resolved' })
	expect(await api.addReply(2, 'Thanks @sara')).toEqual({ id: 9 })
	await api.updateReply(2, 9, 'Edited')
	await api.removeReply(2, 9)
	expect(await api.people('sa')).toEqual([{ id: 'sara', label: 'Sara' }])

	expect(axios.patch).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/2/state', { state: 'resolved' })
	expect(axios.post).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/2/replies', { text: 'Thanks @sara' })
	expect(axios.patch).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/2/replies/9', { text: 'Edited' })
	expect(axios.delete).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/2/replies/9')
	expect(axios.get).toHaveBeenCalledWith('/index.php/apps/threedviewer/api/notes/7/people', { params: { search: 'sa' } })
})

test('a people answer that is not a list is no people', async () => {
	axios.get.mockResolvedValue({ data: {} })

	expect(await (await createNotesApi({ fileId: 7 }).review()).people('x')).toEqual([])
})

test('public link: no resolving, no replies, no people', async () => {
	const api = await createNotesApi({ fileId: 7, shareToken: 'tok' }).review()

	await expect(api.setState(2, 'resolved')).rejects.toThrow('read-only')
	await expect(api.addReply(2, 'Hi')).rejects.toThrow('read-only')
	await expect(api.updateReply(2, 9, 'Hi')).rejects.toThrow('read-only')
	await expect(api.removeReply(2, 9)).rejects.toThrow('read-only')
	await expect(api.people('a')).rejects.toThrow('read-only')
	expect(axios.post).not.toHaveBeenCalled()
	expect(axios.patch).not.toHaveBeenCalled()
	expect(axios.delete).not.toHaveBeenCalled()
})

test('a text sent as the page closes goes in a request the browser finishes, with the request token', async () => {
	document.head.dataset.requesttoken = 'tok'
	const answer = (status, body) => ({ ok: status < 400, status, json: async () => body })
	global.fetch = jest.fn().mockResolvedValueOnce(answer(200, { id: 2 })).mockResolvedValueOnce(answer(404, { error: 'Not found' }))
	const api = createNotesApi({ fileId: 7 })

	expect(await api.update(2, { b: 1 }, { leaving: true })).toEqual({ id: 2 })
	const [url, options] = global.fetch.mock.calls[0]
	expect(url).toBe('/index.php/apps/threedviewer/api/notes/7/2')
	expect(options).toMatchObject({ method: 'PATCH', keepalive: true, headers: { 'Content-Type': 'application/json' } })
	expect(options.headers).toHaveProperty('requesttoken')
	expect(JSON.parse(options.body)).toEqual({ payload: { b: 1 } })
	expect(axios.patch).not.toHaveBeenCalled()
	// Refused, it says so as a request through axios does
	await expect(api.update(2, { b: 1 }, { leaving: true })).rejects.toMatchObject({ response: { status: 404 } })
	delete global.fetch
})
