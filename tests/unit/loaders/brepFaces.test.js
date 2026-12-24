/**
 * The faces OCCT names in a CAD file reach the edge lines: the loaders keep them for each
 * part's mesh, also once its triangles are sorted by colour.
 *
 * @jest-environment node
 */
import { readOcct } from '../../../src/cad/occtReader.js'
import { buildGroupFromOccResult } from '../../../src/loaders/occt-runtime.js'
import { faceOfVertices, facesOf } from '../../../src/loaders/brepFaces.js'
import { featureEdges } from '../../../src/edges/featureEdges.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// Three squares in a row in one plane, a face each; the middle one has a colour of its own
const square = (x) => [x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0]
const part = (colour) => ({
	name: 'plate',
	attributes: { position: { array: [0, 1, 2].flatMap(square) } },
	index: { array: [0, 4, 8].flatMap((v) => [v, v + 1, v + 2, v, v + 2, v + 3]) },
	brep_faces: [
		{ first: 0, last: 1, color: null },
		{ first: 2, last: 3, color: colour },
		{ first: 4, last: 5, color: null },
	],
})
const meshOf = (occMesh) => buildGroupFromOccResult({ success: true, root: { name: 'r', meshes: [0], children: [] }, meshes: [occMesh] }, 'Test', 'STEP').children[0]

test.each([['one colour', null], ['a painted face, whose triangles go last', [1, 0, 0]]])('a part of %s knows the face of each vertex', (_, colour) => {
	const { geometry } = meshOf(part(colour))
	const faceOf = facesOf(geometry)
	expect([...faceOf]).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3])
	const lines = featureEdges({ positions: geometry.attributes.position.array, index: Uint32Array.from(geometry.index.array), faceOf })
	// Eight around the outside and the two borders between the squares
	expect(lines).toHaveLength(2 * 10)
})

test.each(['step', 'iges', 'brep'])('a %s part read in the CAD worker knows them too, each time the assembly has it', (format) => {
	const file = { success: true, root: { name: 'r', meshes: [0], children: [{ name: 'again', meshes: [0], children: [] }] }, meshes: [part([1, 0, 0])] }
	const read = () => file
	const { result, transfer } = readOcct({ ReadStepFile: read, ReadIgesFile: read, ReadBrepFile: read }, { format, bytes: new Uint8Array(1) })
	const root = buildGroupFromOccResult(structuredClone(result, { transfer }), 'Test', 'STEP')
	const [first, again] = [root.children[0], root.children[1].children[0]]

	expect(first.material).toHaveLength(2)
	expect([...facesOf(first.geometry)]).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3])
	expect(facesOf(again.geometry)).toBe(facesOf(first.geometry))
})

test('nothing is kept on the geometry that an export would write', () => {
	expect(meshOf(part(null)).geometry.userData).toEqual({})
})

test('a part OCCT names no faces of has none', () => {
	const { brep_faces: _, ...bare } = part(null)
	expect(facesOf(meshOf(bare).geometry)).toBeNull()
	expect(faceOfVertices({ brep_faces: [{ first: 0, last: 1 }] }, 4)).toBeNull()
})
