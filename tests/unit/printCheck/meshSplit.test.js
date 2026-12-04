/**
 * Separating the faces round an edge that more than two share: each pair that bounds one
 * solid gets the edge to itself, and its copies of the edge's ends move a hair into that
 * solid, so a slicer that joins vertices by place does not join them back.
 */
import { splitNonManifoldEdges } from '../../../src/printCheck/meshSplit.js'
import { inspectMesh } from '../../../src/printCheck/meshAnalysis.js'
import { buildEdges, orientFaces } from '../../../src/printCheck/meshTopology.js'
import { cube, soup, flipped, together } from './meshFixtures.js'

/** The mesh as inspected, and split with the separation the repair uses. */
function splitOf(triangles) {
	const m = inspectMesh({ positions: soup(triangles), index: null })
	const result = splitNonManifoldEdges(m.points, m.tri, m.edges, 2 * m.tolerance)
	return { result, m }
}

/** Two 10 mm cubes that touch along the edge x = 10, y = 10. */
const touching = () => together(cube(10), cube(10, [10, 10, 0]))

test('two cubes touching along an edge come apart into two closed solids', () => {
	const { result } = splitOf(touching())
	const edges = buildEdges(result.tri)
	expect(result).toMatchObject({ split: 1, left: 0 })
	expect(edges.nonManifold).toBe(0)
	expect(edges.boundary).toBe(0)
	expect(orientFaces(result.tri, edges).parts).toBe(2)
	expect(result.points.length / 3).toBe(16)
})

test('a face the wrong way beside the edge still pairs each face with its own cube', () => {
	const triangles = touching()
	// Cube A's right face [1,2,6] runs along the shared edge; turn it
	triangles[6] = flipped(triangles[6])
	const { result } = splitOf(triangles)
	const edges = buildEdges(result.tri)
	expect(edges.nonManifold).toBe(0)
	expect(edges.boundary).toBe(0)
	expect(orientFaces(result.tri, edges)).toMatchObject({ parts: 2, flipped: 1 })
})

test('three cubes touching pairwise along three edges that meet at a corner give three solids', () => {
	const { result } = splitOf(together(cube(10), cube(10, [10, 10, 0]), cube(10, [10, 0, 10])))
	const edges = buildEdges(result.tri)
	expect(result.split).toBe(3)
	expect(edges.nonManifold).toBe(0)
	expect(edges.boundary).toBe(0)
	expect(orientFaces(result.tri, edges).parts).toBe(3)
})

test('no vertex moves further than the separation, and each copy moves into its own cube', () => {
	const { result, m } = splitOf(touching())
	const separation = 2 * m.tolerance
	for (let v = 0; v < m.points.length / 3; v++) {
		const moved = Math.hypot(...[0, 1, 2].map((k) => result.points[v * 3 + k] - m.points[v * 3 + k]))
		expect(moved).toBeLessThanOrEqual(separation * (1 + 1e-9))
	}
	// Every vertex lies inside one of the two cubes
	const boxes = [[[0, 0, 0], [10, 10, 10]], [[10, 10, 0], [20, 20, 10]]]
	for (let v = 0; v < result.points.length / 3; v++) {
		const inside = boxes.some(([lo, hi]) => [0, 1, 2].every((a) => result.points[v * 3 + a] >= lo[a] - 1e-9 && result.points[v * 3 + a] <= hi[a] + 1e-9))
		expect(inside).toBe(true)
	}
	// The two copies of the shared corner (10, 10, 0) are further apart than the weld joins
	const corners = []
	for (let v = 0; v < result.points.length / 3; v++) {
		if (Math.hypot(result.points[v * 3] - 10, result.points[v * 3 + 1] - 10, result.points[v * 3 + 2]) < 1e-3) {
			corners.push([0, 1, 2].map((k) => result.points[v * 3 + k]))
		}
	}
	expect(corners).toHaveLength(2)
	const [p, q] = corners
	expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeGreaterThan(m.tolerance)
})

test('an edge with three faces is left, and counted', () => {
	const spine = [[0, 0, 0], [0, 0, 1]]
	const page = (x, y) => [spine[0], spine[1], [x, y, 0.5]]
	const { result, m } = splitOf([page(1, 0), page(-1, 1), page(-1, -1)])
	expect(result).toMatchObject({ split: 0, left: 1 })
	expect(result.tri).toBe(m.tri)
	expect(result.points).toBe(m.points)
})
