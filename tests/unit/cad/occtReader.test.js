/**
 * What the CAD worker sends the page: OCCT's result as typed arrays, which move between
 * threads without being copied, and which draw the same model.
 *
 * @jest-environment node
 */
import fs from 'node:fs'
import path from 'node:path'
import { flatResult, readOcct } from '../../../src/cad/occtReader.js'
import { facesOf } from '../../../src/loaders/brepFaces.js'
import { buildGroupFromOccResult } from '../../../src/loaders/occt-runtime.js'
import { occtBox } from '../helpers/freecadDocument.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const RED = [1, 0, 0]
const BLUE = [0, 0, 1]

/** Every number of a model's geometry, its parts of a colour and those colours */
const drawn = (root) => {
	const meshes = []
	root.traverse((node) => node.isMesh && meshes.push({
		name: node.name,
		under: node.parent.name,
		position: [...node.geometry.attributes.position.array],
		normal: [...node.geometry.attributes.normal.array],
		index: [...node.geometry.index.array],
		groups: node.geometry.groups,
		faces: [...facesOf(node.geometry)],
		colours: [node.material].flat().map((material) => material.color.toArray()),
	}))
	return meshes
}

it('holds every number in a typed array, and lists each buffer once to hand over', () => {
	const box = occtBox()
	box.meshes[0].color = RED
	box.meshes[0].brep_faces[2].color = BLUE
	const { result, transfer } = flatResult(box)
	const [mesh] = result.meshes

	expect(mesh.position).toBeInstanceOf(Float32Array)
	expect(mesh.index).toBeInstanceOf(Uint16Array)
	expect(mesh.runs).toEqual([{ colour: RED, count: 30 }, { colour: BLUE, count: 6 }])
	expect([...mesh.index.slice(-6)]).toEqual(box.meshes[0].index.array.slice(12, 18))
	// Each corner's face, for the edges between them
	expect(mesh.faceOf).toBeInstanceOf(Uint32Array)
	expect(transfer).toEqual([mesh.position.buffer, mesh.index.buffer, mesh.faceOf.buffer])
	// Nothing of OCCT's own lists is left to be copied
	expect(JSON.stringify(result)).not.toContain('brep_faces')
})

it('numbers the corners of a part of more than 65,535 points in 32 bits', () => {
	const points = 70000
	const { result } = flatResult({
		success: true,
		root: null,
		meshes: [{ name: '', attributes: { position: { array: new Array(points * 3).fill(0) } }, index: { array: [0, 1, 69999] } }],
	})
	expect(result.meshes[0].index).toEqual(new Uint32Array([0, 1, 69999]))
})

it('keeps a result with nothing in it as it is, for the loader to say so', () => {
	expect(flatResult({ success: false }).result).toEqual({ success: false, root: null, meshes: [] })
	expect(flatResult(undefined).result).toEqual({ success: false, root: null, meshes: [] })
})

it('passes over a mesh with no points, as before', () => {
	const box = occtBox()
	box.meshes.push({ name: 'empty', attributes: {}, index: { array: [] } })
	const { result } = flatResult(box)
	expect(buildGroupFromOccResult(result, 'test', 'STEP').children).toHaveLength(1)
})

it('paints a FreeCAD shape before its triangles are sorted by colour', () => {
	const look = { colour: RED, faces: [RED, RED, BLUE, RED, RED, RED], opacity: 1 }
	const { result } = readOcct({ ReadBrepFile: () => occtBox() }, { format: 'brep', bytes: new Uint8Array(1), look })
	expect(result.meshes[0].runs.map(({ colour }) => colour)).toEqual([RED, BLUE])
})

it('draws the same model from what it sends as from what OCCT gave', async () => {
	const dist = path.resolve(process.cwd(), 'node_modules/occt-import-js/dist')
	const occt = await jest.requireActual('occt-import-js')({ locateFile: (name) => path.join(dist, name) })
	const bytes = new Uint8Array(fs.readFileSync(path.join(dist, '../test/testfiles/cax-if/as1_pe_203.stp')))

	const { result, transfer } = readOcct(occt, { format: 'step', bytes, products: true })
	const sent = structuredClone(result, { transfer })

	const before = drawn(buildGroupFromOccResult(occt.ReadStepFile(bytes, null), 'test', 'STEP'))
	expect(before.length).toBeGreaterThan(5)
	before.forEach(({ faces }) => expect(Math.max(...faces)).toBeGreaterThan(1))
	expect(drawn(buildGroupFromOccResult(sent, 'test', 'STEP'))).toEqual(before)
	// Handed over, not copied
	expect(result.meshes[0].position).toHaveLength(0)
	expect(sent.products.size).toBeGreaterThan(0)
})
