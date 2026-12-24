/**
 * A CAD part keeps the colours set on its faces.
 *
 * OCCT gives a mesh one colour and, beside it, the triangles of each face with the face's
 * own colour, which the app never read: a part coloured face by face opened plain grey.
 */
import fs from 'node:fs'
import path from 'node:path'
import { buildGroupFromOccResult } from '../../../src/loaders/occt-runtime.js'
import { occtBox } from '../helpers/freecadDocument.js'

const RED = [1, 0, 0]
const BLUE = [0, 0, 1]

/**
 * @param {Array<?number[]>} faces - The colour of each of a box's six faces
 * @param {number[]} [colour] - The part's own
 * @return {object} What OCCT returns for it
 */
function box(faces, colour) {
	const result = occtBox()
	result.meshes[0].color = colour
	result.meshes[0].brep_faces.forEach((face, i) => { face.color = faces[i] ?? null })
	return result
}

/**
 * @param {object} mesh - A mesh
 * @return {Record<string, number[]>} The faces (pairs of triangles, by their corners)
 *   drawn in each colour, in the order they are drawn
 */
function facesByColour(mesh) {
	const original = occtBox().meshes[0].index.array
	const faceOf = new Map(Array.from({ length: 12 }, (_, t) => [original.slice(3 * t, 3 * t + 3).join(), Math.floor(t / 2)]))
	const index = Array.from(mesh.geometry.index.array)
	return Object.fromEntries(mesh.geometry.groups.map(({ start, count, materialIndex }) => {
		const faces = new Set()
		for (let i = start; i < start + count; i += 3) {
			faces.add(faceOf.get(index.slice(i, i + 3).join()))
		}
		return [mesh.material[materialIndex].color.getHexString(), [...faces]]
	}))
}

test('faces are drawn in their own colours, each colour once, the rest in the part\'s', () => {
	const mesh = buildGroupFromOccResult(box([RED, null, BLUE, RED], [0, 1, 0]), 'test', 'STEP').children[0]

	expect(mesh.geometry.index.count).toBe(36)
	expect(facesByColour(mesh)).toEqual({ ff0000: [0, 3], '00ff00': [1, 4, 5], '0000ff': [2] })
	expect(mesh.geometry.groups).toEqual([
		{ start: 0, count: 12, materialIndex: 0 },
		{ start: 12, count: 18, materialIndex: 1 },
		{ start: 30, count: 6, materialIndex: 2 },
	])
})

test('a face with no colour is the default grey when the part has none either', () => {
	const mesh = buildGroupFromOccResult(box([RED]), 'test', 'STEP').children[0]

	expect(facesByColour(mesh)).toEqual({ ff0000: [0], 888888: [1, 2, 3, 4, 5] })
})

test('a part of one colour keeps one material and no groups', () => {
	const plain = buildGroupFromOccResult(box([], [0, 1, 0]), 'test', 'STEP').children[0]
	expect(plain.material.color.getHexString()).toBe('00ff00')
	expect(plain.geometry.groups).toEqual([])
	expect(Array.from(plain.geometry.index.array)).toEqual(occtBox().meshes[0].index.array)

	// Coloured on every face alike, with no colour of its own
	const painted = buildGroupFromOccResult(box([RED, RED, RED, RED, RED, RED]), 'test', 'STEP').children[0]
	expect(painted.material.color.getHexString()).toBe('ff0000')
	expect(painted.geometry.groups).toEqual([])
})

test('faces a file lists wrongly leave every triangle drawn once', () => {
	const result = box([RED], [0, 1, 0])
	result.meshes[0].brep_faces[0] = { first: -3, last: 99, color: RED }
	result.meshes[0].brep_faces[1] = { first: 4, last: 5, color: BLUE }

	const mesh = buildGroupFromOccResult(result, 'test', 'STEP').children[0]

	expect(mesh.geometry.index.count).toBe(36)
	expect(facesByColour(mesh)).toEqual({ ff0000: [0, 1, 3, 4, 5], '0000ff': [2] })
})

test('a STEP file FreeCAD wrote, read with OCCT itself, has its red, blue and green faces', async () => {
	const DIST = path.resolve(process.cwd(), 'node_modules/occt-import-js/dist')
	const occt = await jest.requireActual('occt-import-js')({ locateFile: (name) => path.join(DIST, name) })
	const file = fs.readFileSync(path.join(DIST, '../test/testfiles/cube-fcstd/cube.step'))

	const root = buildGroupFromOccResult(occt.ReadStepFile(new Uint8Array(file), null), 'test', 'STEP')

	const meshes = []
	root.traverse((node) => node.isMesh && meshes.push(node))
	expect(meshes).toHaveLength(1)
	expect(meshes[0].material.map((material) => material.color.getHexString()).sort()).toEqual(['0000ff', '00aa00', 'cccccc', 'ff0000'])
	expect(meshes[0].geometry.groups.reduce((sum, { count }) => sum + count, 0)).toBe(meshes[0].geometry.index.count)
})
