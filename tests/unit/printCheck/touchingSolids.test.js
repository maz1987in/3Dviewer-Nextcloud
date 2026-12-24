/**
 * Solids that share a whole face, as stacked blocks and multi-body CAD exports have, and
 * hollow solids with every face the wrong way round: what a repair leaves is closed, and
 * encloses what the solids do.
 */
import { repairMesh } from '../../../src/printCheck/meshRepair.js'
import { analyzeMesh } from '../../../src/printCheck/meshAnalysis.js'
import { edgeReport } from '../../../src/printCheck/closedMesh.js'
import { cube, flipped, signedVolume, soup, together, trianglesOf } from './meshFixtures.js'

/** Repair triangles read from an STL, and read what an STL written of the result has in it. */
function repaired(triangles) {
	const result = repairMesh({ positions: soup(triangles), index: null })
	const written = trianglesOf(result)
	return { ...result, volume: signedVolume(written), read: edgeReport({ positions: soup(written) }) }
}

/**
 * A cylinder, its ends cut into triangles from one corner of the rim.
 *
 * @param {number} segments - Faces round it
 * @param {number} from - Its lowest z
 * @param {number} first - Which corner the ends are cut from
 * @return {number[][][]} Its triangles, facing out
 */
function cylinder(segments, from, first = 0) {
	const at = (i, z) => [10 * Math.cos(((i % segments) / segments) * Math.PI * 2), 10 * Math.sin(((i % segments) / segments) * Math.PI * 2), z]
	const triangles = []
	for (let i = 0; i < segments; i++) {
		triangles.push([at(i, from), at(i + 1, from), at(i + 1, from + 10)], [at(i, from), at(i + 1, from + 10), at(i, from + 10)])
	}
	for (let i = 1; i + 1 < segments; i++) {
		triangles.push([at(first, from + 10), at(first + i, from + 10), at(first + i + 1, from + 10)], [at(first, from), at(first + i + 1, from), at(first + i, from)])
	}
	return triangles
}
const cylinderVolume = (segments) => segments / 2 * 100 * Math.sin(Math.PI * 2 / segments) * 10

describe('two solids that share a whole face come out closed, with what both enclose', () => {
	test.each([
		['cubes side by side, the shared face cut along different diagonals', together(cube(10), cube(10, [10, 0, 0])), 2000],
		['cubes one in front of the other', together(cube(10), cube(10, [0, 10, 0])), 2000],
		['cubes stacked, the shared face cut along the same diagonal', together(cube(10), cube(10, [0, 0, 10])), 2000],
		['three cubes in a row', together(cube(10), cube(10, [10, 0, 0]), cube(10, [20, 0, 0])), 3000],
		['stacked 64-sided cylinders', together(cylinder(64, 0), cylinder(64, 10)), 2 * cylinderVolume(64)],
	])('%s', (name, triangles, volume) => {
		const { read, after, summary, before, volume: left } = repaired(triangles)

		expect(before.fixable).toBe(true)
		expect(read).toMatchObject({ closed: true })
		expect(after).toMatchObject({ closed: true, nonManifoldEdges: 0, insideOutParts: 0 })
		expect(Math.abs(left / volume - 1)).toBeLessThan(0.001)
		// What it says it separated is not in what it says is left
		expect(summary.splitEdges).toBe(before.nonManifoldEdges - after.nonManifoldEdges)
	})

	test('stacked cylinders, however their ends are cut', () => {
		const failed = []
		for (let turn = 1; turn < 16; turn++) {
			const { read, volume } = repaired(together(cylinder(16, 0), cylinder(16, 10, turn)))
			if (!read.closed || Math.abs(volume / (2 * cylinderVolume(16)) - 1) > 0.001) {
				failed.push(turn)
			}
		}
		expect(failed).toEqual([])
	})
})

describe('what only looks like it stays', () => {
	test('a sheet with a face on each side is one sheet, and not gone', () => {
		const sheet = [[[0, 0, 0], [10, 0, 0], [10, 10, 0]], [[0, 0, 0], [10, 10, 0], [0, 10, 0]]]
		const report = analyzeMesh({ positions: soup(together(sheet, sheet.map(flipped))) })

		expect(report).toMatchObject({ duplicateFaces: 2, openEdges: 4, nonManifoldEdges: 0 })
	})

	test('a wall across the inside of a box is left, and the box round it', () => {
		// A 10 x 10 x 20 box, its sides cut at the height of the wall
		const wall = [[[0, 0, 10], [10, 0, 10], [10, 10, 10]], [[0, 0, 10], [10, 10, 10], [0, 10, 10]]]
		const outer = together(cube(10), cube(10, [0, 0, 10])).filter((triangle) => !triangle.every(([, , z]) => z === 10))
		const { summary, after, changed, index } = repaired(together(outer, wall))

		expect(changed).toBe(false)
		expect(index.length / 3).toBe(outer.length + 2)
		expect(summary).toMatchObject({ removedDuplicateFaces: 0, splitEdges: 0, filledHoles: 0 })
		expect(after.nonManifoldEdges).toBe(4)
	})

	test('a face there twice, facing the same way, is a repeat', () => {
		expect(repaired([...cube(), ...cube().slice(0, 3)])).toMatchObject({ summary: { removedDuplicateFaces: 3 }, read: { closed: true } })
	})
})

describe('a hollow solid with every face the wrong way round', () => {
	const hollow = [...cube(10), ...cube(4, [3, 3, 3]).map(flipped)]
	const cored = [...hollow, ...cube(2, [4, 4, 4])]

	test('keeps its hollow', () => {
		const { volume, summary, after } = repaired(hollow.map(flipped))

		expect(volume).toBeCloseTo(1000 - 64, 3)
		expect(summary.turnedParts).toBe(2)
		expect(after).toMatchObject({ insideOutParts: 0, fixable: false })
	})

	test('keeps what is in the hollow solid', () => {
		expect(repaired(cored.map(flipped)).volume).toBeCloseTo(1000 - 64 + 8, 3)
	})

	test('is left alone when it was right, with a solid in its hollow or not', () => {
		expect(repaired(hollow)).toMatchObject({ changed: false })
		expect(repaired(cored)).toMatchObject({ changed: false })
	})

	test('gets only its outside turned when that alone was wrong', () => {
		const outside = [...cube(10).map(flipped), ...cube(4, [3, 3, 3]).map(flipped)]
		const { volume, summary } = repaired(outside)

		expect(volume).toBeCloseTo(936, 3)
		expect(summary.turnedParts).toBe(1)
	})

	test.each([
		['beside its mirrored twin, which is right', [], 2 * 936],
		['beside its mirrored twin and a small solid', cube(2, [30, 0, 0]), 2 * 936 + 8],
	])('keeps its hollow %s', (name, more, volume) => {
		// The faces of a part mirrored in its file are left the wrong way round
		const mirrored = hollow.map((triangle) => triangle.map(([x, y, z]) => [-x - 5, y, z]))
		const { volume: left, summary, after } = repaired(together(hollow, mirrored, more))

		expect(left).toBeCloseTo(volume, 3)
		expect(summary.turnedParts).toBe(2)
		expect(after).toMatchObject({ insideOutParts: 0, fixable: false })
	})

	test('is turned without the solids beside it that lie inside one another on purpose', () => {
		const beside = together(cube(10, [30, 0, 0]), cube(4, [33, 3, 3]))
		const { volume, summary } = repaired(together(hollow.map(flipped), beside))

		expect(volume).toBeCloseTo(936 + 1064, 3)
		expect(summary.turnedParts).toBe(2)
	})

	test('a solid that lies inside another on purpose is left as it is', () => {
		const { volume, changed } = repaired(together(cube(10), cube(4, [3, 3, 3])))

		expect(changed).toBe(false)
		expect(volume).toBeCloseTo(1064, 3)
	})
})
