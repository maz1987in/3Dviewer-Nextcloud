/**
 * What a worker sends the page of an IFC file: each shape and colour once, where each is
 * drawn, and all of it in buffers that can be handed over.
 *
 * @jest-environment node
 */
import fs from 'node:fs'
import path from 'node:path'
import { openIfc, readIfc } from '../../../src/cad/ifcReader.js'
import { createIfcApi } from '../../../src/loaders/ifcRuntime.js'

jest.mock('../../../src/loaders/ifcRuntime.js', () => ({ createIfcApi: jest.fn() }))

const bytes = new Uint8Array(fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/two-walls.ifc')))

beforeAll(async () => {
	const { IfcAPI } = jest.requireActual('web-ifc')
	const api = new IfcAPI()
	await api.Init()
	createIfcApi.mockResolvedValue(api)
})

it('lists a wall drawn three times as one shape, one colour and three places', async () => {
	const read = await openIfc()
	const { result, transfer } = read({ bytes })
	const sent = structuredClone(result, { transfer })

	expect(sent.schema).toBe('IFC4')
	expect(sent.shapes.size).toBe(1)
	const [[id, shape]] = sent.shapes
	expect(shape.positions).toHaveLength(shape.normals.length)
	expect(shape.indices).toHaveLength(36)
	expect(sent.colours).toHaveLength(1)
	expect([...sent.places.ids]).toEqual([26, id, 30, id, 41, id])
	expect([...sent.places.colours]).toEqual([0, 0, 0])
	expect(sent.places.matrices).toHaveLength(48)
	// Handed over, not copied
	expect(result.places.ids).toHaveLength(0)
})

it('closes the file when reading its shapes fails', () => {
	const api = { OpenModel: () => 3, StreamAllMeshes: () => { throw new Error('unreachable') }, CloseModel: jest.fn() }
	expect(() => readIfc(api, { bytes })).toThrow('unreachable')
	expect(api.CloseModel).toHaveBeenCalledWith(3)
})
