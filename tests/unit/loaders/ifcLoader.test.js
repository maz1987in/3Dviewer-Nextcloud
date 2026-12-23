/**
 * The IFC loader's bridge from web-ifc to three.js, with web-ifc itself reading the file:
 * colours are the file's, and a shape or a colour used many times is held once.
 */
import fs from 'node:fs'
import path from 'node:path'
import IfcLoader from '../../../src/loaders/types/ifc.js'
import { createIfcApi } from '../../../src/loaders/ifcRuntime.js'

jest.mock('../../../src/loaders/ifcRuntime.js', () => ({
	...jest.requireActual('../../../src/loaders/ifcRuntime.js'),
	createIfcApi: jest.fn(),
}))

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const FILE = fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/two-walls.ifc'), 'utf8')

/**
 * @param {string} text - An IFC file
 * @return {Promise<object>} The model
 */
async function load(text) {
	const { object3D } = await new IfcLoader().loadModel(new Uint8Array(Buffer.from(text)).buffer, {})
	return object3D
}

describe('read with web-ifc', () => {
	let api

	beforeAll(async () => {
		const { IfcAPI } = jest.requireActual('web-ifc')
		api = new IfcAPI()
		api.SetWasmPath(`${path.resolve(process.cwd(), 'node_modules/web-ifc')}/`, true)
		await api.Init()
	})

	beforeEach(() => {
		createIfcApi.mockResolvedValue(api)
	})

	it('draws an element in the colour the file gives it', async () => {
		const styled = FILE.replace('ENDSEC;\nEND-ISO', [
			'#900=IFCCOLOURRGB($,0.5,0.25,0.1);',
			'#901=IFCSURFACESTYLERENDERING(#900,0.,$,$,$,$,$,$,.NOTDEFINED.);',
			"#902=IFCSURFACESTYLE('Timber',.BOTH.,(#901));",
			'#903=IFCSTYLEDITEM(#23,(#902),$);',
			'ENDSEC;\nEND-ISO',
		].join('\n'))
		expect(styled).not.toBe(FILE)

		const root = await load(styled)

		expect(root.children.map((mesh) => mesh.material.color.getHexString())).toContain('80401a')
	})
})

describe('a shape and a colour used many times', () => {
	const RED = { x: 1, y: 0, z: 0, w: 1 }
	const GLASS = { x: 0.5, y: 0.5, z: 1, w: 0.3 }

	/**
	 * web-ifc's part in a load, over placements of its own
	 *
	 * @param {Array<{geometry: number, color?: object, x?: number}>} placements - Element by element
	 * @param {number[]} [empty] - The shapes that have no triangles
	 * @return {object} The API, with each handle given out
	 */
	const stub = (placements, empty = []) => {
		const handles = []
		return {
			handles,
			OpenModel: () => 1,
			CloseModel: jest.fn(),
			StreamAllMeshes: (model, each) => placements.forEach(({ geometry, color = RED, x = 0 }, i) => each({
				expressID: 100 + i,
				geometries: {
					size: () => 1,
					get: () => ({ geometryExpressID: geometry, color, flatTransformation: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1] }),
				},
			})),
			GetGeometry: jest.fn((model, id) => {
				const none = empty.includes(id)
				const handle = {
					GetVertexData: () => 0,
					GetVertexDataSize: () => (none ? 0 : 18),
					GetIndexData: () => 0,
					GetIndexDataSize: () => (none ? 0 : 3),
					delete: jest.fn(),
				}
				handles.push(handle)
				return handle
			}),
			GetVertexArray: (at, size) => new Float32Array([0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1].slice(0, size)),
			GetIndexArray: (at, size) => new Uint32Array([0, 1, 2].slice(0, size)),
		}
	}

	it('is read from the file once and held once, each element still its own', async () => {
		const api = stub(Array.from({ length: 100 }, (_, i) => ({ geometry: 7, x: i })))
		createIfcApi.mockResolvedValue(api)

		const { children } = await load('')

		expect(children).toHaveLength(100)
		expect(new Set(children.map((mesh) => mesh.geometry)).size).toBe(1)
		expect(new Set(children.map((mesh) => mesh.material)).size).toBe(1)
		expect(api.GetGeometry).toHaveBeenCalledTimes(1)
		expect(api.handles[0].delete).toHaveBeenCalledTimes(1)
		expect(new Set(children.map((mesh) => mesh.name)).size).toBe(100)
		expect(new Set(children.map((mesh) => mesh.position.x)).size).toBe(100)
		expect(children[42].userData.ifc).toEqual({ expressID: 142, geometryExpressID: 7 })
	})

	it('has a material for each colour, and glass its own', async () => {
		createIfcApi.mockResolvedValue(stub([{ geometry: 7 }, { geometry: 7, color: GLASS }, { geometry: 8, color: GLASS }, { geometry: 8, color: { ...GLASS, w: 1 } }]))

		const { children } = await load('')

		expect(children[1].material).toBe(children[2].material)
		expect(new Set(children.map((mesh) => mesh.material)).size).toBe(3)
		expect(children.map((mesh) => [mesh.material.transparent, mesh.material.opacity])).toEqual([[false, 1], [true, 0.3], [true, 0.3], [false, 1]])
	})

	it('is not shared with the next model opened', async () => {
		createIfcApi.mockImplementation(async () => stub([{ geometry: 7 }]))
		const [first, second] = [await load(''), await load('')]

		expect(first.children[0].geometry).not.toBe(second.children[0].geometry)
		expect(first.children[0].material).not.toBe(second.children[0].material)
	})
})
