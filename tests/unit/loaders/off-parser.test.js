/**
 * Unit tests for the OFF (Object File Format) parser.
 *
 * The loader itself exercises three.js via processModel(); here we test the
 * pure parsing path — input text → BufferGeometry attributes — so we can run
 * in jsdom without touching GPU-only code paths.
 */
import * as THREE from 'three'
import OffLoader from '../../../src/loaders/types/off.js'

function makeLoader() {
	return new OffLoader()
}

describe('OFF parser', () => {
	test('parses the canonical tetrahedron example', () => {
		const text = `OFF
4 4 0
0.0 0.0 0.0
1.0 0.0 0.0
0.0 1.0 0.0
0.0 0.0 1.0
3 0 1 2
3 0 2 3
3 0 3 1
3 1 3 2
`
		const { geometry, hasColors } = makeLoader().parse(text)

		expect(hasColors).toBe(false)
		// 4 triangles × 3 verts each = 12 position vertices (non-indexed)
		expect(geometry.attributes.position.count).toBe(12)
		expect(geometry.attributes.color).toBeUndefined()
	})

	test('triangulates an N-gon face via fan decomposition', () => {
		// Single 5-vertex face → 3 triangles → 9 position vertices
		const text = `OFF
5 1 0
0 0 0
1 0 0
2 0 0
2 1 0
0 1 0
5 0 1 2 3 4
`
		const { geometry } = makeLoader().parse(text)
		expect(geometry.attributes.position.count).toBe(9)
	})

	test('ignores inline comments and blank lines', () => {
		const text = `OFF
# tetrahedron with comments
3 1 0
  # verts follow
0 0 0
1 0 0
0 1 0

3 0 1 2
`
		const { geometry } = makeLoader().parse(text)
		expect(geometry.attributes.position.count).toBe(3)
	})

	test('reads COFF per-vertex float colors', () => {
		const text = `COFF
3 1 0
0 0 0  1.0 0.0 0.0
1 0 0  0.0 1.0 0.0
0 1 0  0.0 0.0 1.0
3 0 1 2
`
		const { geometry, hasColors } = makeLoader().parse(text)
		expect(hasColors).toBe(true)
		expect(geometry.attributes.color.count).toBe(3)
		const c = geometry.attributes.color.array
		// Fan-triangulated single triangle → 3 output verts in 0,1,2 order
		expect(c[0]).toBeCloseTo(1.0)
		expect(c[1]).toBeCloseTo(0.0)
		expect(c[2]).toBeCloseTo(0.0)
		expect(c[3 + 1]).toBeCloseTo(1.0) // second vert green
		expect(c[6 + 2]).toBeCloseTo(1.0) // third vert blue
	})

	test('normalizes COFF integer (0-255) colors to 0-1', () => {
		const text = `COFF
3 1 0
0 0 0  255 0 0
1 0 0  0 255 0
0 1 0  0 0 255
3 0 1 2
`
		const { geometry, hasColors } = makeLoader().parse(text)
		expect(hasColors).toBe(true)
		const c = geometry.attributes.color.array
		expect(c[0]).toBeCloseTo(1.0)
		expect(c[3 + 1]).toBeCloseTo(1.0)
		expect(c[6 + 2]).toBeCloseTo(1.0)
	})

	test('rejects non-OFF input', () => {
		expect(() => makeLoader().parse('not an OFF file\n'))
			.toThrow(/Not an OFF file/)
	})

	test('rejects binary OFF', () => {
		expect(() => makeLoader().parse('OFF BINARY\n'))
			.toThrow(/Binary OFF/)
	})

	test('rejects zero-geometry header', () => {
		expect(() => makeLoader().parse('OFF\n0 0 0\n'))
			.toThrow(expect.objectContaining({ type: 'empty', cause: expect.objectContaining({ message: expect.stringMatching(/empty geometry/) }) }))
	})

	test('leaves out a face of fewer than 3 corners', () => {
		const text = `OFF
3 2 0
0 0 0
1 0 0
0 1 0
2 0 1
3 0 1 2
`
		expect(makeLoader().parse(text).geometry.attributes.position.count).toBe(3)
	})

	test('rejects a face naming a vertex the file does not have', () => {
		expect(() => makeLoader().parse('OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 7\n')).toThrow(/OFF face #0/)
	})

	test('reads counts on the header line, and a file with no line breaks at all', () => {
		for (const text of ['OFF 3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n', 'OFF 3 1 0 0 0 0 1 0 0 0 1 0 3 0 1 2', 'COFF 3 1 0 0 0 0 1 0 0 1 0 0 0 1 0 0 1 0 0 0 1 3 0 1 2']) {
			const { geometry } = makeLoader().parse(text)
			expect([...geometry.attributes.position.array]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0])
		}
	})

	test('cuts a concave face within its outline', () => {
		// An arrowhead: a fan from its first corner would cover the notch
		const { geometry } = makeLoader().parse('OFF\n4 1 0\n0 0 0\n2 1 0\n0 2 0\n0.5 1 0\n4 0 1 2 3\n')
		const fan = makeLoader().parse('OFF\n4 1 0\n2 1 0\n0 2 0\n0.5 1 0\n0 0 0\n4 0 1 2 3\n')
		for (const { attributes } of [geometry, fan.geometry]) {
			expect(areaOf(attributes.position.array)).toBeCloseTo(1.5, 6)
		}
	})
})

/**
 * @param {ArrayLike<number>} p - Triangles' corners
 * @return {number} The sum of their areas
 */
function areaOf(p) {
	let area = 0
	for (let i = 0; i < p.length; i += 9) {
		area += Math.abs((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 6] - p[i]) * (p[i + 4] - p[i + 1])) / 2
	}
	return area
}

// 0x80 as the screen has it, in the linear light a colour attribute holds
const HALF = 0.21586

describe('OFF colours', () => {
	const triangle = (header, vertices, face = '3 0 1 2') => `${header}\n3 1 0\n${vertices.join('\n')}\n${face}\n`
	const colours = (text) => {
		const { geometry, hasColors } = makeLoader().parse(text)
		expect(geometry.attributes.position.count).toBeGreaterThan(0)
		expect(hasColors).toBe(true)
		return [...geometry.attributes.color.array].map((value) => Math.round(value * 1e4) / 1e4)
	}
	const close = (value) => expect.closeTo(value, 3)

	test('per vertex with an alpha, as MeshLab writes them (0 to 255)', () => {
		expect(colours(triangle('COFF', ['0 0 0 255 0 0 255', '1 0 0 0 255 0 255', '0 1 0 128 128 128 255'])))
			.toEqual([1, 0, 0, 0, 1, 0, close(HALF), close(HALF), close(HALF)])
	})

	test('per vertex with an alpha, 0 to 1', () => {
		expect(colours(triangle('COFF', ['0 0 0 1.0 0.0 0.0 1.0', '1 0 0 0.0 1.0 0.0 1.0', '0 1 0 0.50196 0.50196 0.50196 1.0'])))
			.toEqual([1, 0, 0, 0, 1, 0, close(HALF), close(HALF), close(HALF)])
	})

	test('0 to 255 or 0 to 1 by the whole file, not by its first vertex', () => {
		expect(colours(triangle('COFF', ['0 0 0 1 0 0', '1 0 0 0 255 0', '0 1 0 0 0 128']))[4]).toBe(1)
		expect(colours(triangle('COFF', ['0 0 0 1 0 0', '1 0 0 0 255 0', '0 1 0 0 0 128']))[0]).toBeLessThan(0.001)
	})

	test('on some faces, as OpenSCAD writes them, the others in the viewer\'s grey', () => {
		const text = `OFF 4 4 0
0 0 0
1 0 0
0 1 0
0 0 1
3 0 2 1 255 0 0
3 0 1 3
3 0 3 2 0 0 255 128
3 1 2 3 0 255 0
`
		const read = colours(text)
		const faces = [0, 1, 2, 3].map((face) => read.slice(face * 9, face * 9 + 9))
		const all = (...colour) => [...colour, ...colour, ...colour]
		const grey = close(0.24620)
		expect(faces).toEqual([all(1, 0, 0), all(grey, grey, grey), all(0, 0, 1), all(0, 1, 0)])
	})

	test('are drawn as they are, not darkened by the material\'s own', async () => {
		const load = async (text) => (await makeLoader().loadModel(new TextEncoder().encode(text).buffer, { THREE })).object3D.material
		expect(await load(triangle('COFF', ['0 0 0 255 0 0', '1 0 0 0 255 0', '0 1 0 0 0 255']))).toMatchObject({ vertexColors: true, color: { r: 1, g: 1, b: 1 } })
		expect((await load(triangle('OFF', ['0 0 0', '1 0 0', '0 1 0']))).color.getHex()).toBe(0x888888)
	})

	test('a file with normals opens, and is drawn without colours', () => {
		const { geometry, hasColors } = makeLoader().parse(triangle('NOFF', ['0 0 0 0 0 1', '1 0 0 0 0 1', '0 1 0 0 0 1']))
		expect([...geometry.attributes.position.array]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0])
		expect(hasColors).toBe(false)
	})

	test.each([
		// The header says the same in both orders in files met with, so the numbers tell
		['NCOFF, colours first (MeshLab)', 'NCOFF', (colour, normal) => `${colour} ${normal}`],
		['CNOFF, normals first (Geomview)', 'CNOFF', (colour, normal) => `${normal} ${colour}`],
		['NCOFF, normals first', 'NCOFF', (colour, normal) => `${normal} ${colour}`],
	])('beside normals: %s', (_, header, order) => {
		const vertices = [['0 0 0', '255 0 0 255'], ['1 0 0', '0 255 0 255'], ['0 1 0', '0 0 255 255']]
			.map(([at, colour]) => `${at} ${order(colour, '0.0 0.6 0.8')}`)
		expect(colours(triangle(header, vertices))).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
	})

	test('beside a place on a texture', () => {
		expect(colours(triangle('STCOFF', ['0 0 0 255 0 0 255 0.1 0.2', '1 0 0 0 255 0 255 0.1 0.2', '0 1 0 0 0 255 255 0.1 0.2'])))
			.toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
	})
})
