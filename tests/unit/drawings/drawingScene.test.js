/**
 * What the app lays out itself where dxf-viewer falls short: attributes, splines.
 */
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { areaOf, block, dxfFile, extent, font, layer, line, ofType } from '../helpers/dxfFile.js'

// dxf-viewer counts its blocks and entities in the console
beforeAll(() => { jest.spyOn(console, 'log').mockImplementation(() => {}) })
afterAll(() => { console.log.mockRestore() })

const read = (parts) => readDxf(dxfFile(parts), font)

describe('a block\'s attribute', () => {
	const LAYERS = [layer('0'), layer('A', 1), layer('B', 3)]
	const tag = block('TAG', [line([-1, -1], [1, -1])])
	const insert = [0, 'INSERT', 5, 'AA', 8, 'B', 66, 1, 2, 'TAG', 10, 0, 20, 0, 30, 0]
	const attribute = (groups) => [0, 'ATTRIB', 5, 'AB', 330, 'AA', ...groups, 10, 0, 20, 0, 30, 0, 40, 10, 1, 'E12', 2, 'NO', 70, 0]
	const letters = async (groups, layers = LAYERS) => {
		const content = await read({ layers, blocks: [tag], entities: [insert, attribute(groups), [0, 'SEQEND']] })
		return { content, letters: ofType(content.primitives, 'TRIANGLE') }
	}

	test('is narrowed by its width factor, and keeps its height', async () => {
		const text = await read({ entities: [[0, 'TEXT', 8, '0', 10, 0, 20, 0, 30, 0, 40, 10, 41, 0.7, 1, 'E12']] })

		const found = extent((await letters([8, 'A', 41, 0.7])).letters)

		found.flat().forEach((value, i) => expect(value).toBeCloseTo(extent(text.primitives).flat()[i], 4))
	})

	test('is on its own layer, in its own colour', async () => {
		const { letters: found, content } = await letters([8, 'A', 62, 5])

		expect(found[0]).toMatchObject({ layer: 'A', color: 0x0000ff })
		expect(content.primitives.find(({ type }) => type === 'POLYLINE').layer).toBe('B')
	})

	test('is off when its layer is', async () => {
		const { content } = await letters([8, 'A'], [layer('0'), layer('A', -1), layer('B', 3)])

		expect(buildDrawing(content).children.map(({ name, visible }) => [name, visible]).sort()).toEqual([['A', false], ['B', true]])
	})

	test('on layer 0, or coloured by its block, takes what the block is placed with', async () => {
		expect((await letters([8, '0'])).letters[0]).toMatchObject({ layer: 'B', color: 0x00ff00 })
		expect((await letters([8, 'A', 62, 0])).letters[0]).toMatchObject({ layer: 'A', color: 0x00ff00 })
	})

	test('of several lines is read up to the text object inside it', async () => {
		// The object's own groups, which are not the attribute's: a 70 that would hide it
		const embedded = [101, 'Embedded Object', 70, 1, 10, 500, 20, 500, 30, 0, 40, 99, 1, '']
		const { content } = await letters([8, 'A'])
		const multiline = await read({ layers: LAYERS, blocks: [tag], entities: [insert, [...attribute([8, 'A']), ...embedded], [0, 'SEQEND']] })

		expect(multiline.primitives).toEqual(content.primitives)
	})
})

describe('a spline', () => {
	const spline = (degree, knots, points, weights = []) => [0, 'SPLINE', 8, '0', 70, weights.length ? 4 : 8, 71, degree, 72, knots.length, 73, points.length, 74, 0,
		...knots.flatMap((k) => [40, k]), ...weights.flatMap((w) => [41, w]), ...points.flatMap(([x, y, z = 0]) => [10, x, 20, y, 30, z])]
	const HALF = Math.SQRT1_2
	/** A circle of radius 10 as CAD programs write one in NURBS: nine points, four quarters. */
	const CIRCLE = {
		knots: [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4],
		points: [[10, 0], [10, 10], [0, 10], [-10, 10], [-10, 0], [-10, -10], [0, -10], [10, -10], [10, 0]],
		weights: [1, HALF, 1, HALF, 1, HALF, 1, HALF, 1],
	}
	/** A 100 x 100 square of four cubics, its knots spaced unevenly. */
	const third = (a, b) => [1, 2].map((i) => a.map((value, axis) => value + (b[axis] - value) * i / 3))
	const CORNERS = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]
	const SQUARE = {
		knots: [0, 0, 0, 0, 1, 1, 1, 4, 4, 4, 5.5, 5.5, 5.5, 9, 9, 9, 9],
		points: [CORNERS[0], ...CORNERS.slice(1).flatMap((corner, i) => [...third(CORNERS[i], corner), corner])],
	}
	const nearest = (vertices, [x, y]) => Math.min(...vertices.map((v) => Math.hypot(v[0] - x, v[1] - y)))

	test('with weights is the circle it stands for, as smooth as one', async () => {
		const { primitives: [circle] } = await read({ entities: [spline(2, CIRCLE.knots, CIRCLE.points, CIRCLE.weights)] })

		for (const [x, y] of circle.vertices) {
			expect(Math.hypot(x, y)).toBeCloseTo(10, 4)
		}
		// 5 degrees a segment, as arcs are drawn
		expect(circle.vertices.length).toBeGreaterThanOrEqual(72)
		expect(circle.vertices.length).toBeLessThan(100)
	})

	test('goes through its corners', async () => {
		const { primitives: [square] } = await read({ entities: [spline(3, SQUARE.knots, SQUARE.points)] })

		for (const corner of CORNERS) {
			expect(nearest(square.vertices, corner)).toBeLessThan(1e-4)
		}
	})

	test('at the edge of a hatch does both', async () => {
		const edge = ({ degree, knots, points, weights = [] }) => [72, 4, 94, degree, 73, weights.length ? 1 : 0, 74, 0, 95, knots.length, 96, points.length,
			...knots.flatMap((k) => [40, k]), ...points.flatMap(([x, y], i) => [10, x, 20, y, ...(weights.length ? [42, weights[i]] : [])]), 97, 0]
		const hatch = (what) => [0, 'HATCH', 8, '0', 10, 0, 20, 0, 30, 0, 2, 'SOLID', 70, 1, 71, 0, 91, 1, 92, 1, 93, 1, ...edge(what), 97, 0, 75, 0, 76, 1, 98, 0]

		const disc = await read({ entities: [hatch({ degree: 2, ...CIRCLE })] })
		const square = await read({ entities: [hatch({ degree: 3, ...SQUARE })] })

		disc.primitives.flatMap(({ vertices }) => vertices).forEach(([x, y]) => expect(Math.hypot(x, y)).toBeCloseTo(10, 4))
		expect(areaOf(square.primitives)).toBeCloseTo(10000, 1)
	})

	test('without knots, or with weights that make no sense, is still drawn', async () => {
		const points = [[0, 0], [10, 10], [20, 10], [30, 0]]
		const plain = await read({ entities: [spline(3, [0, 0, 0, 0, 1, 1, 1, 1], points)] })

		expect((await read({ entities: [spline(3, [0, 0, 0, 0, 1, 1, 1, 1], points, [1, 0, -1, 1])] })).primitives).toEqual(plain.primitives)
		expect((await read({ entities: [spline(3, [], points)] })).primitives).toHaveLength(1)
	})

	test('in space has its weights too', async () => {
		const upright = CIRCLE.points.map(([x, y]) => [x, 0, y])

		const { flat, primitives: [circle] } = await read({ entities: [spline(2, CIRCLE.knots, upright, CIRCLE.weights)] })

		expect(flat).toBe(false)
		circle.vertices.forEach(([x, , z]) => expect(Math.hypot(x, z)).toBeCloseTo(10, 9))
	})
})
