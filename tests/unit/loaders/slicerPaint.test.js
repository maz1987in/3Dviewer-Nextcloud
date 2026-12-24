/**
 * Faces painted with a slicer's multi-material brush. The codes are written by hand after
 * TriangleSelector::serialize and perform_split in the slicers' source: digits are read from
 * the last to the first, and the pieces of a split triangle come last one first.
 */
import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from 'three'
import { paintGeometry, readTriangles } from '../../../src/loaders/slicerPaint.js'
import { computeMeshStats } from '../../../src/utils/modelMeasures.js'
import { boxes } from './fixtures/slicerProjects.js'

/**
 * A geometry of the corners and triangles given.
 *
 * @param {number[]} positions - xyz of each corner
 * @param {number[]} index - Three corners a triangle
 * @return {BufferGeometry}
 */
function geometryOf(positions, index) {
	const geometry = new BufferGeometry()
	geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
	geometry.setIndex(new BufferAttribute(new Uint32Array(index), 1))
	return geometry
}

/** One triangle, with corners at 0, 8 along x and 8 along y */
const triangle = () => geometryOf([0, 0, 0, 8, 0, 0, 0, 8, 0], [0, 1, 2])
/** A closed solid whose slanted face is its last triangle; the others begin at any corner */
const tetrahedron = (from = 0) => geometryOf([0, 0, 0, 8, 0, 0, 0, 8, 0, 0, 0, 8], [
	...[[0, 2, 1], [0, 1, 3], [0, 3, 2]].flatMap((face) => [0, 1, 2].map((i) => face[(i + from) % 3])), 1, 2, 3,
])

const paint = (geometry, codes, options = {}) => paintGeometry(geometry, new Map(Object.entries(codes).map(([i, code]) => [Number(i), code])), { own: 1, filaments: 16, ...options })

/**
 * The area each filament covers and where its middle is.
 *
 * @param {{geometry: BufferGeometry, extruders: number[]}} painted - From paintGeometry
 * @return {Object<number, {area: number, at: number[]}>} By filament
 */
function areas({ geometry, extruders }) {
	const { index } = geometry
	const found = {}
	geometry.groups.forEach(({ start, count, materialIndex }) => {
		let area = 0
		const middle = new Vector3()
		for (let i = start; i < start + count; i += 3) {
			const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(geometry.getAttribute('position'), index.getX(i + k)))
			const own = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2
			area += own
			middle.addScaledVector(a.add(b).add(c), own / 3)
		}
		found[extruders[materialIndex]] = { area, at: middle.divideScalar(area).toArray().map((n) => Math.round(n * 1000) / 1000) }
	})
	return found
}

describe('a triangle painted whole', () => {
	it.each([['8', 2], ['0C', 3], ['1C', 4], ['dc', 16]])('%s is filament %i', (code, extruder) => {
		expect(paint(tetrahedron(), { 1: code }).extruders).toEqual([1, extruder])
		expect(paint(tetrahedron(), { 0: code, 1: code, 2: code, 3: code }).extruders).toEqual([extruder])
	})

	it('keeps every corner, and the mesh one', () => {
		const { geometry } = paint(tetrahedron(), { 3: '8' })
		expect(geometry.getAttribute('position').count).toBe(4)
		expect(geometry.groups).toEqual([{ start: 0, count: 9, materialIndex: 0 }, { start: 9, count: 3, materialIndex: 1 }])
		expect(Array.from(geometry.index.array).slice(9)).toEqual([1, 2, 3])
	})

	it('is not painted in the part\'s own filament, in none, or in one the project lacks', () => {
		expect(paint(tetrahedron(), { 0: '4', 1: '0', 2: '1C' }, { filaments: 3 })).toBeNull()
		expect(paint(tetrahedron(), { 0: '8' }, { own: 2 })).toBeNull()
		expect(paint(tetrahedron(), {})).toBeNull()
	})
})

describe('a triangle a stroke covers some of', () => {
	it('is split in two from a corner to the middle of the side across from it', () => {
		// 1: one side split, from corner 0; then the second piece (filament 3), the first (2)
		expect(areas(paint(triangle(), { 0: '80C1' }))).toEqual({
			2: { area: 16, at: [4, 1.333, 0] },
			3: { area: 16, at: [1.333, 4, 0] },
		})
		// 5: from corner 1, so between that and the middle of the side from 2 to 0
		expect(areas(paint(triangle(), { 0: '80C5' }))).toEqual({
			2: { area: 16, at: [2.667, 4, 0] },
			3: { area: 16, at: [2.667, 1.333, 0] },
		})
	})

	it('is split in three where two sides are', () => {
		// 2: from corner 0; the four-sided rest is in two, filaments 4 and 3, the tip 2
		expect(areas(paint(triangle(), { 0: '80C1C2' }))).toEqual({
			2: { area: 8, at: [1.333, 1.333, 0] },
			3: { area: 8, at: [4, 1.333, 0] },
			4: { area: 16, at: [2.667, 4, 0] },
		})
	})

	it('is split in four where all are, and pieces again', () => {
		// The middle piece comes first (filament 2); the last, at corner 0, is split in turn
		expect(areas(paint(triangle(), { 0: '80C10C0C83' }))).toMatchObject({
			2: { area: 12 },
			3: { area: 20 },
		})
	})

	it('is not split when all its pieces are of one filament', () => {
		const { geometry, extruders } = paint(triangle(), { 0: '88883' })
		expect(extruders).toEqual([2])
		expect(geometry.index.count).toBe(3)
	})

	it.each([
		['one side of the slanted face', { 3: '481' }],
		['all of them', { 3: '48483' }],
		['a small spot, split again and again', { 3: '448434843' }],
		['two faces that share a split side', { 3: '48483', 1: '482' }],
	])('leaves a closed mesh closed, facing the same way: %s', (_, codes) => {
		for (const from of [0, 1, 2]) {
			const before = computeMeshStats(new Mesh(tetrahedron(from)))
			const after = computeMeshStats(new Mesh(paint(tetrahedron(from), codes).geometry))
			expect(before.watertight).toBe(true)
			expect(after).toMatchObject({ watertight: true, boundaryEdges: 0, nonManifoldEdges: 0 })
			expect(after.volume).toBeCloseTo(before.volume, 4)
			expect(after.surfaceArea).toBeCloseTo(before.surfaceArea, 4)
		}
	})

	it('is drawn whole, in what covers most of it, in a part with too many pieces', () => {
		const { geometry, extruders } = paint(tetrahedron(), { 1: '80C1C2', 2: '04841' }, { most: 6 })
		expect(extruders).toEqual([1, 4])
		expect(geometry.index.count).toBe(12)
	})

	it('does not multiply without end where triangles repeat', () => {
		const copies = Array.from({ length: 50 }, () => [0, 1, 2]).flat()
		const geometry = geometryOf([0, 0, 0, 8, 0, 0, 0, 8, 0], copies)
		expect(paint(geometry, { 0: '48483' }, { most: 100 }).geometry.index.count).toBe(150)
	})
})

it('ignores a code it can\'t read', () => {
	const deep = '1'.repeat(200)
	for (const code of ['', 'x', '1', '81', '8881', 'C', 'D', '88D', '8 1', deep]) {
		expect(paint(tetrahedron(), { 0: code })).toBeNull()
	}
})

it('reads the codes of one mesh among others, by either slicer\'s name for them', () => {
	const text = `<model>${boxes([{ paint: { 3: '4' } }])}${boxes([{ paint: { 0: '8' } }, { paint: { 5: '0C' } }], 'slic3rpe:mmu_segmentation')}</model>`
	expect(readTriangles(text, text.indexOf('<mesh>'))).toEqual({ count: 12, codes: new Map([[3, '4']]) })
	expect(readTriangles(text, text.lastIndexOf('<mesh>'))).toEqual({ count: 24, codes: new Map([[0, '8'], [17, '0C']]) })
})
