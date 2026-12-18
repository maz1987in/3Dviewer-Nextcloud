/**
 * The sample model: a rocket of named parts, saved once into the user's files and
 * opened from there; pressed again, the copy already there is opened.
 */
import * as THREE from 'three'
import axios from '@nextcloud/axios'
import { buildSampleModel, ensureSampleModel, SAMPLE_FOLDER, SAMPLE_NAME } from '../../../src/utils/sampleModel.js'

jest.mock('@nextcloud/axios')
jest.mock('@nextcloud/router')

const fileIdResponse = (id) => ({ data: `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/x</d:href><d:propstat><d:prop><oc:fileid>${id}</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>` })
const httpError = (status) => Object.assign(new Error(String(status)), { response: { status } })
const makeFile = jest.fn(async () => new Blob(['glb'], { type: 'model/gltf-binary' }))

beforeEach(() => jest.clearAllMocks())

test('the rocket is a group of named parts, each a mesh', () => {
	const rocket = buildSampleModel(THREE)
	const names = rocket.children.map((child) => child.name)
	expect(rocket.name).toBe('Toy rocket')
	expect(names).toEqual(expect.arrayContaining(['Body', 'Nose cone', 'Window', 'Engine nozzle', 'Fin 1', 'Fin 2', 'Fin 3']))
	expect(new Set(names).size).toBe(names.length)
	expect(rocket.children.every((child) => child.isMesh)).toBe(true)
})

test('the rocket stands on the ground about 23 cm tall', () => {
	const box = new THREE.Box3().setFromObject(buildSampleModel(THREE))
	expect(box.min.y).toBeCloseTo(0, 3)
	expect(box.max.y).toBeCloseTo(0.23, 2)
})

test('a sample already in the files is opened, not saved again', async () => {
	axios.request.mockResolvedValueOnce(fileIdResponse(42))
	await expect(ensureSampleModel('alice', { makeFile })).resolves.toEqual({
		id: 42,
		name: SAMPLE_NAME,
		path: `${SAMPLE_FOLDER}/${SAMPLE_NAME}`,
		folder_path: SAMPLE_FOLDER,
	})
	expect(makeFile).not.toHaveBeenCalled()
	expect(axios.put).not.toHaveBeenCalled()
})

test('with no sample yet, the folder is made, the file saved and its id read', async () => {
	axios.request
		.mockRejectedValueOnce(httpError(404)) // no file yet
		.mockResolvedValueOnce({}) // MKCOL
		.mockResolvedValueOnce(fileIdResponse(7))
	axios.put.mockResolvedValue({})
	const sample = await ensureSampleModel('alice', { makeFile })
	expect(sample.id).toBe(7)
	expect(axios.request.mock.calls[1][0]).toMatchObject({ method: 'MKCOL', url: '/remote.php/dav/files/alice/3D%20Viewer%20samples' })
	expect(axios.put.mock.calls[0][0]).toBe('/remote.php/dav/files/alice/3D%20Viewer%20samples/Toy%20rocket.glb')
	// Never over a file of that name
	expect(axios.put.mock.calls[0][2].headers['If-None-Match']).toBe('*')
})

test('a folder that is there already, or a file another tab just saved, is fine', async () => {
	axios.request
		.mockRejectedValueOnce(httpError(404))
		.mockRejectedValueOnce(httpError(405))
		.mockResolvedValueOnce(fileIdResponse(9))
	axios.put.mockRejectedValue(httpError(412))
	await expect(ensureSampleModel('alice', { makeFile })).resolves.toMatchObject({ id: 9 })
})

test('a folder the user may not write in is an error', async () => {
	axios.request
		.mockRejectedValueOnce(httpError(404))
		.mockResolvedValueOnce({})
	axios.put.mockRejectedValue(httpError(403))
	await expect(ensureSampleModel('alice', { makeFile })).rejects.toMatchObject({ response: { status: 403 } })
})
