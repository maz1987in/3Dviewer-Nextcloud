import { readOff } from '../../../src/openscad/readOff.js'

const off = (points, faces) => ['OFF', `${points.length} ${faces.length} 0`, ...points.map((p) => p.join(' ')), ...faces, ''].join('\n')
const area = (positions) => {
	let total = 0
	for (let i = 0; i < positions.length; i += 9) {
		const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.slice(i, i + 9)
		const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az]
		// Along Y, the way these faces look; a triangle turned over would take away
		total += (uz * vx - ux * vz) / 2
	}
	return total
}

it('gives each colour its triangles, with Y up', () => {
	const groups = readOff(off([[0, 0, 0], [1, 0, 0], [0, 2, 0], [0, 0, 3]], ['3 0 1 2 249 215 44', '3 0 1 3 255 0 0 102', '3 1 2 3 249 215 44']))
	expect(groups.map(({ color, positions }) => [color, positions.length / 9])).toEqual([[[249, 215, 44], 2], [[255, 0, 0, 102], 1]])
	expect([...groups[1].positions]).toEqual([0, 0, -0, 1, 0, -0, 0, 3, -0])
})

it('draws a face without a colour in OpenSCAD\'s yellow', () => {
	expect(readOff(off([[0, 0, 0], [1, 0, 0], [0, 1, 0]], ['3 0 1 2 ']))[0].color).toEqual([249, 215, 44])
})

it.each([
	['up', '5 0 1 2 3 4', 1],
	['down', '5 4 3 2 1 0', -1],
])('cuts a concave face looking %s into triangles that keep its shape and side', (_, face, side) => {
	// A square of 100 with a notch of 35 cut out of one side
	const [{ positions }] = readOff(off([[0, 0, 0], [10, 0, 0], [10, 10, 0], [5, 3, 0], [0, 10, 0]], [face]))
	expect(positions).toHaveLength(27)
	expect(area(positions)).toBeCloseTo(side * 65)
})
