/**
 * A solid whose surface is split between meshes, as every glTF with a colour per material has
 * it, is one solid to Print check: a hole whose walls are the mesh beside it is no hole. Run
 * through the worker's own jobs, on the page.
 */
import { cube, flipped, indexed, signedVolume, soup, trianglesOf } from './meshFixtures.js'

const posted = []
const ANSWERS = (id) => posted.find(({ message }) => message.id === id && message.type !== 'progress')?.message
let nextId = 1

/** Run one job, and give its result. */
function job(message) {
	const id = nextId++
	self.onmessage({ data: { id, ...message } })
	const answer = ANSWERS(id)
	if (answer.type === 'error') {
		throw new Error(answer.message)
	}
	return answer.result
}

beforeAll(async () => {
	self.postMessage = (message) => posted.push({ message })
	await import('../../../src/printCheck/printCheck.worker.js')
})
beforeEach(() => { posted.length = 0 })

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const MIRRORED = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const AXES = { up: [0, 0, 1], width: [1, 0, 0], depth: [0, 1, 0] }

/** Two triangles over a quad, corners counter-clockwise seen from outside. */
const quad = (a, b, c, d) => [[a, b, c], [a, c, d]]

/** The corners of a square of side 2r about (10, 10), at height z, counter-clockwise from above. */
const square = (r, z) => [[10 - r, 10 - r, z], [10 + r, 10 - r, z], [10 + r, 10 + r, z], [10 - r, 10 + r, z]]

/** A 20 x 20 x 5 plate with a 6 x 6 hole through it: everything but the hole's walls, and those. */
function plate() {
	const body = []
	const walls = []
	const [o0, o5, i0, i5] = [square(10, 0), square(10, 5), square(3, 0), square(3, 5)]
	for (let k = 0; k < 4; k++) {
		const n = (k + 1) % 4
		body.push(...quad(o5[k], o5[n], i5[n], i5[k]), ...quad(o0[n], o0[k], i0[k], i0[n]), ...quad(o0[k], o0[n], o5[n], o5[k]))
		walls.push(...quad(i0[n], i0[k], i5[k], i5[n]))
	}
	return { body, walls }
}

/** Triangles as Draco leaves them: on a grid over the mesh's own box, so many bits a side. */
function onGrid(triangles, bits) {
	const corners = triangles.flat()
	const min = [0, 1, 2].map((axis) => Math.min(...corners.map((corner) => corner[axis])))
	const range = Math.max(...[0, 1, 2].map((axis) => Math.max(...corners.map((corner) => corner[axis])) - min[axis]))
	const step = range / (2 ** bits - 1)
	return triangles.map((triangle) => triangle.map((corner) => corner.map((value, axis) => min[axis] + Math.round((value - min[axis]) / step) * step)))
}

const part = (triangles) => ({ ...indexed(triangles), surface: true })
const volumeOf = (results) => results.reduce((sum, result) => sum + signedVolume(trianglesOf(result)), 0)
const repair = (...meshes) => job({ type: 'repair', parts: meshes.map(part), millimetresPerUnit: 1 })
const analyze = (meshes, matrices = meshes.map(() => IDENTITY)) => job({
	type: 'analyze', parts: meshes.map(part), scales: meshes.map(() => 1), matrices, millimetresPerUnit: 1,
})

describe('a plate whose hole has walls of another colour', () => {
	const { body, walls } = plate()

	test('is 1820 mm3 as drawn', () => {
		expect(signedVolume([...body, ...walls])).toBeCloseTo(1820, 6)
	})

	test('has nothing wrong with it', () => {
		const reports = analyze([body, walls])

		expect(reports).toHaveLength(1)
		expect(reports[0]).toMatchObject({ openEdges: 0, nearVertices: 0, insideOutParts: 0, closed: true, fixable: false, holes: { count: 0 } })
		expect(reports[0].volume).toBeCloseTo(1820, 6)
	})

	test('keeps its hole through a repair', () => {
		const results = repair(body, walls)

		expect(volumeOf(results)).toBeCloseTo(1820, 3)
		expect(results.reduce((sum, { summary }) => sum + summary.filledHoles + summary.turnedParts, 0)).toBe(0)
		expect(results.every(({ closedReport }) => closedReport.closed)).toBe(true)
	})

	test('keeps it too when its corners were written in the float next to the walls\'', () => {
		const off = walls.map((triangle) => triangle.map(([x, y, z]) => [x * (1 + 2 ** -22), y, z]))
		const results = repair(body, off)

		expect(volumeOf(results)).toBeCloseTo(1820, 1)
		expect(results).toHaveLength(1)
		expect(results[0].after).toMatchObject({ closed: true, nearVertices: 0 })
	})

	// Draco writes each mesh's corners on a grid of its own, so the two rims come out a little apart
	test.each([
		['the default 14 bits', 14, 1],
		['11 bits', 11, 1],
		['11 bits, modelled in metres', 11, 1000],
		['11 bits, seventeen tenths the size', 11, 1 / 1.7],
	])('keeps it when each mesh was compressed on its own grid: %s', (name, bits, millimetresPerUnit) => {
		const parts = [body, walls].map((triangles) => part(onGrid(triangles.map((triangle) => triangle.map((corner) => corner.map((value) => value / millimetresPerUnit))), bits)))
		const results = job({ type: 'repair', parts, millimetresPerUnit })
		const reports = job({ type: 'analyze', parts, scales: [millimetresPerUnit, millimetresPerUnit], matrices: [IDENTITY, IDENTITY], millimetresPerUnit })

		expect(reports).toHaveLength(1)
		expect(reports[0]).toMatchObject({ closed: true, openEdges: 0, fixable: false })
		expect(results).toHaveLength(1)
		expect(results[0].closedReport.closed).toBe(true)
		expect(results[0].summary).toMatchObject({ filledHoles: 0, turnedParts: 0 })
		expect(Math.abs(volumeOf(results) * millimetresPerUnit ** 3 / 1820 - 1)).toBeLessThan(0.002)
	})

	test('is one closed part, whose volume is that of the whole', () => {
		job({ type: 'load', parts: [part(cube(5, [40, 0, 0])), part(body), part(walls)] })
		const matrices = [IDENTITY, IDENTITY, IDENTITY]
		const reports = job({ type: 'closed', matrices, millimetresPerUnit: 1 })

		expect(reports.map(({ closed, members }) => ({ closed, members }))).toEqual([{ closed: true, members: [0] }, { closed: true, members: [1, 2] }])
		const measured = job({ type: 'measure', matrices, axes: AXES, thresholdDeg: 45, bedEpsilon: 0.01, groups: [[1, 2]] })
		expect(measured.volume).toBeCloseTo(125 + 1820, 6)
	})

	test('is whole wherever its parts are placed, mirrored too', () => {
		// The walls kept at a quarter of the size, off to the side, and mirrored by their matrix
		const own = walls.map((triangle) => flipped(triangle).map(([x, y, z]) => [-x / 4 + 7, y / 4, z / 4]))
		const place = [-4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 4, 0, 28, 0, 0, 1]
		const matrices = [IDENTITY, place]

		expect(analyze([body, own], matrices)[0]).toMatchObject({ closed: true, flippedFaces: 0, insideOutParts: 0, fixable: false })
		job({ type: 'load', parts: [part(body), part(own)] })
		expect(job({ type: 'measure', matrices, axes: AXES, thresholdDeg: 45, bedEpsilon: 0.01, groups: [[0, 1]] }).volume).toBeCloseTo(1820, 6)
	})

	test('has a side that is really missing filled, and only that', () => {
		// Without the two triangles of its outer side at y = 0
		const open = body.filter((triangle) => !triangle.every(([, y]) => y === 0))
		const [report] = analyze([open, walls])
		const results = repair(open, walls)

		expect(report).toMatchObject({ holes: { count: 1, fillable: 1 }, openEdges: 4 })
		expect(results[0].summary.filledHoles).toBe(1)
		expect(volumeOf(results)).toBeCloseTo(1820, 3)
	})
})

test('a cube with a colour for each side is one solid', () => {
	const sides = [0, 1, 2, 3, 4, 5].map((i) => cube().slice(i * 2, i * 2 + 2))

	expect(analyze(sides)).toHaveLength(1)
	expect(volumeOf(repair(...sides))).toBeCloseTo(1000, 3)
	// With one side gone, that one is filled
	const [result] = repair(...sides.slice(1))
	expect(result.summary.filledHoles).toBe(1)
	expect(signedVolume(trianglesOf(result))).toBeCloseTo(1000, 3)
})

test('a cube with a colour for each side is one solid when each side was compressed on its own', () => {
	// Sides that are not flat to an axis, and none on a round number, so every corner is three places
	const turn = ([x, y, z]) => [0.8 * x - 0.6 * y + 0.123, 0.6 * x + 0.8 * y + 0.0457, z + 0.0789]
	const sides = [0, 1, 2, 3, 4, 5].map((i) => onGrid(cube().slice(i * 2, i * 2 + 2).map((triangle) => triangle.map(turn)), 11))
	const results = repair(...sides)

	expect(results).toHaveLength(1)
	expect(results[0].summary.filledHoles).toBe(0)
	expect(volumeOf(results)).toBeGreaterThan(995)
	expect(volumeOf(results)).toBeLessThan(1005)
})

test('two open boxes with a gap between them that can be seen stay two parts', () => {
	// The sides that face one another are missing, 0.1 mm apart
	const open = (at, missing) => cube(10, at).filter((_, i) => !missing.includes(i))
	const results = repair(open([0, 0, 0], [6, 7]), open([10.1, 0, 0], [10, 11]))

	expect(results.map(({ summary }) => summary.filledHoles)).toEqual([1, 1])
	expect(volumeOf(results)).toBeCloseTo(2000, 3)
})

test('two open boxes that meet along one edge stay two parts, each mended', () => {
	const open = (at) => cube(10, at).filter((_, i) => i !== 2 && i !== 3)
	const results = repair(open([0, 0, 0]), open([10, 0, 0]))

	expect(analyze([open([0, 0, 0]), open([10, 0, 0])])).toHaveLength(2)
	expect(results.map(({ summary }) => summary.filledHoles)).toEqual([1, 1])
	expect(volumeOf(results)).toBeCloseTo(2000, 3)
})

test('a part drawn twice is analysed as two', () => {
	const shared = { positions: soup(cube()), index: null }
	const reports = job({ type: 'analyze', parts: [shared, shared], scales: [1, 1], matrices: [IDENTITY, MIRRORED], millimetresPerUnit: 1 })

	expect(reports).toHaveLength(2)
	expect(reports.every(({ closed, insideOutParts }) => closed && insideOutParts === 0)).toBe(true)
})
