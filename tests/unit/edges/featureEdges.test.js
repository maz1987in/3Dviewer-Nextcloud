/**
 * Which lines a mesh is outlined with. A cube has twelve, whichever way its file writes it;
 * three's own EdgesGeometry is the yardstick for meshes that name no faces.
 */
import { BoxGeometry, CylinderGeometry, EdgesGeometry, SphereGeometry } from 'three'
import { featureEdges } from '../../../src/edges/featureEdges.js'

const meshOf = (geometry) => ({ positions: geometry.attributes.position.array, index: geometry.index?.array ?? null })
/** The lines as sorted text, each from its lower end, so two lists compare whatever their order */
const written = (points) => {
	const lines = []
	for (let i = 0; i < points.length; i += 6) {
		const end = (at) => Array.from(points.slice(at, at + 3), (n) => (Math.round(n * 1e4) / 1e4 + 0).toFixed(4)).join(',')
		lines.push([end(i), end(i + 3)].sort().join(' '))
	}
	return lines.sort()
}
const drawn = ({ positions }, lines) => written(Array.from(lines).flatMap((v) => Array.from(positions.slice(v * 3, v * 3 + 3))))

test('a cube has its twelve edges and no diagonal, with an index and without', () => {
	const cube = new BoxGeometry(2, 3, 4)
	const expected = written(new EdgesGeometry(cube, 30).attributes.position.array)
	expect(expected).toHaveLength(12)
	for (const mesh of [meshOf(cube), meshOf(cube.toNonIndexed())]) {
		expect(drawn(mesh, featureEdges(mesh))).toEqual(expected)
	}
})

test('a cylinder keeps its rims and has no line down its side', () => {
	const cylinder = new CylinderGeometry(1, 1, 5, 32)
	const mesh = meshOf(cylinder)
	const lines = featureEdges(mesh)
	expect(lines).toHaveLength(2 * 64)
	expect(drawn(mesh, lines)).toEqual(written(new EdgesGeometry(cylinder, 30).attributes.position.array))
})

test('a smooth shape has none', () => {
	expect(featureEdges(meshOf(new SphereGeometry(1, 32, 24)))).toHaveLength(0)
})

test('a triangle wound the wrong way does not get lines of its own', () => {
	const mesh = meshOf(new BoxGeometry(1, 1, 1))
	const index = mesh.index.slice()
	;[index[0], index[1]] = [index[1], index[0]]
	expect(featureEdges({ ...mesh, index })).toHaveLength(2 * 12)
})

test('where a surface ends there is a line', () => {
	// A square of two triangles, the second of which has a neighbour on one side only
	const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0])
	expect(featureEdges({ positions, index: new Uint16Array([0, 1, 2, 0, 2, 3]) })).toHaveLength(2 * 4)
})

describe('a mesh that names its faces', () => {
	// Two squares side by side in one plane, each with vertices of its own, as OCCT gives them
	const positions = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 2, 0, 0, 2, 1, 0, 1, 1, 0])
	const index = new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])

	test('is outlined where two faces meet, however flat', () => {
		expect(featureEdges({ positions, index, faceOf: new Uint32Array([1, 1, 1, 1, 2, 2, 2, 2]) })).toHaveLength(2 * 7)
	})

	test('and not where a face meets itself, as a round hole does along its seam', () => {
		expect(featureEdges({ positions, index, faceOf: new Uint32Array(8).fill(1) })).toHaveLength(2 * 6)
	})

	test('nor inside a face, however sharp', () => {
		const cube = meshOf(new BoxGeometry(1, 1, 1))
		expect(featureEdges({ ...cube, faceOf: new Uint32Array(24).fill(1) })).toHaveLength(0)
	})
})

test('a mesh with nothing to outline is no error', () => {
	expect(featureEdges({ positions: new Float32Array(0), index: null })).toHaveLength(0)
	expect(featureEdges({ positions: new Float32Array(9).fill(NaN), index: null })).toHaveLength(0)
	// A triangle without an area, and corners past the last vertex
	expect(featureEdges({ positions: new Float32Array(9), index: null })).toHaveLength(0)
	expect(featureEdges({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), index: new Uint16Array([0, 1, 9]) })).toHaveLength(0)
})
