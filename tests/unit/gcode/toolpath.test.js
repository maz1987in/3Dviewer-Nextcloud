/**
 * Which moves of a G-code file are drawn. A slicer's file says what is printed through its
 * E values, which have to be read the way the printer does, or most of the print is missing.
 */
import { readFileSync } from 'fs'
import path from 'path'
import { readToolpath } from '../../../src/gcode/toolpath.js'

const moves = (text) => readToolpath(text).layers.flatMap(({ z, positions }) => {
	const list = []
	for (let i = 0; i < positions.length; i += 6) {
		// Back to the file's own axes, Z up
		const point = (o) => [positions[o], -positions[o + 2], positions[o + 1]].map((v) => Math.round(v * 1000) / 1000 + 0)
		list.push({ z, from: point(i), to: point(i + 3) })
	}
	return list
})
const ends = (text) => moves(text).map(({ to }) => to)

const square = (header, e) => {
	const lines = [header]
	let total = 0
	for (let layer = 1; layer <= 10; layer++) {
		lines.push(`G1 Z${(layer * 0.2).toFixed(1)} F600`, 'G1 X0 Y0 F9000')
		for (const [x, y] of [[40, 0], [40, 40], [0, 40], [0, 0]]) {
			total += 1.33
			lines.push(`G1 X${x} Y${y} E${e(total)}`)
		}
	}
	return lines.join('\n')
}

describe('extrusion', () => {
	it('draws every printed move when E is relative (M83), as PrusaSlicer, Orca and Bambu Studio write it', () => {
		expect(moves(square('M83', () => '1.33'))).toHaveLength(40)
	})

	it('draws the same moves when E is a running total (M82)', () => {
		expect(moves(square('M82', (total) => total.toFixed(5)))).toEqual(moves(square('M83', () => '1.33')))
	})

	it('starts the total again at G92 E0', () => {
		expect(ends('M82\nG1 X10 E5\nG92 E0\nG1 X20 E.4\nG1 X30 E.8')).toEqual([[10, 0, 0], [20, 0, 0], [30, 0, 0]])
	})

	it('draws a printed move however long, and a travel move however short', () => {
		expect(ends('M83\nG1 X200 E8\nG1 X199 Y0\nG0 X198\nG1 X0 E8')).toEqual([[200, 0, 0], [0, 0, 0]])
	})

	it('draws the fine moves of a curve', () => {
		expect(moves('M83\nG1 X.05 E.0012\nG1 X.1 E.0012')).toHaveLength(2)
	})

	it('leaves out retractions, wipes and primes', () => {
		expect(ends('M83\nG1 X10 E1\nG1 E-2\nG1 X12 E-.5\nG1 X20\nG1 E2.5\nG1 X30 E1')).toEqual([[10, 0, 0], [30, 0, 0]])
	})

	it('draws a G0 that extrudes, as a purge line can', () => {
		expect(ends('M83\nG0 X10 E2')).toEqual([[10, 0, 0]])
	})

	it('does not draw the moves before the first extrusion', () => {
		expect(ends('M83\nG1 X50 Y50 F9000\nG1 X60 E1')).toEqual([[60, 50, 0]])
	})
})

describe('files that extrude nothing', () => {
	it('draws the cutting moves of a mill or laser, and not its rapids', () => {
		const result = readToolpath('G21 G90\nG0 X10 Y10\nG1 Z-1 F100\nG1 X20\nG0 Z5')
		expect(result.extrudes).toBe(false)
		expect(ends('G21 G90\nG0 X10 Y10\nG1 Z-1 F100\nG1 X20\nG0 Z5')).toEqual([[10, 10, -1], [20, 10, -1]])
	})

	it('reads CNC style: two-digit codes, line numbers, comments, no spaces, repeated motion', () => {
		expect(ends('%\nN10 G90 G21 (setup)\nN20 G00 X0 Y0\nN30G01X5Y0F300\nN40 X5 Y5\nx0 y5 ; lower case\nN50 M30')).toEqual([[5, 0, 0], [5, 5, 0], [0, 5, 0]])
	})

	it('reads inches as millimetres', () => {
		expect(ends('G20\nG1 X1 Y2')).toEqual([[25.4, 50.8, 0]])
	})

	it('ends the motion in force at a canned cycle', () => {
		expect(ends('G1 X5\nG81 X10 Y10 Z-5 R1\nX20 Y20\nG1 X6')).toEqual([[5, 0, 0], [6, 0, 0]])
	})
})

describe('positions', () => {
	it('adds relative moves up (G91)', () => {
		expect(ends('M83\nG91\nG1 X5 E1\nG1 X5 Y5 E1\nG90\nG1 X0 Y0 E1')).toEqual([[5, 0, 0], [10, 5, 0], [0, 0, 0]])
	})

	it('keeps the head where it is when G92 renames the place', () => {
		expect(ends('G1 X10\nG92 X0\nG1 X5')).toEqual([[10, 0, 0], [15, 0, 0]])
	})

	it('takes nothing from commands that only look like moves', () => {
		const text = 'M83\nG1 X10 E1\nM204 X900 Y900\nG4 P500\nG10 X3\nT1\nM117 X99 done\nEXCLUDE_OBJECT_START NAME=X1\nSET_VELOCITY_LIMIT ACCEL=5000\nG29 X80 Y80\nG92.1\nG1 X20 E1'
		expect(moves(text)).toEqual([
			{ z: 0, from: [0, 0, 0], to: [10, 0, 0] },
			{ z: 0, from: [10, 0, 0], to: [20, 0, 0] },
		])
	})

	it('starts a layer at each height', () => {
		expect(readToolpath('M83\nG1 Z.2\nG1 X5 E1\nG1 Z.4\nG1 X0 E1').layers.map(({ z }) => z)).toEqual([0.2, 0.4])
	})

	it('keeps a layer whole when the head lifts to travel, as Bambu Studio does at every move', () => {
		const hop = 'G3 Z.6 I1 J0 P1\nG1 X9 Y9 Z.6\nG1 Z.2\nG1 X5 Y5 E1\n'
		const { layers } = readToolpath(`M83\nG1 Z.2\nG1 X5 E1\n${hop.repeat(3)}G1 Z.4\nG1 X0 E1`)
		expect(layers.map(({ z, positions }) => [z, positions.length / 6])).toEqual([[0.2, 4], [0.4, 1]])
	})

	it('starts a layer at each object when they are printed one by one', () => {
		expect(readToolpath('M83\nG1 Z.2\nG1 X5 E1\nG1 Z.4\nG1 X0 E1\nG1 Z.2\nG1 X9 E1').layers.map(({ z }) => z)).toEqual([0.2, 0.4, 0.2])
	})
})

describe('arcs', () => {
	const radii = (text, cx, cy) => moves(text).map(({ to }) => Math.hypot(to[0] - cx, to[1] - cy))

	it('draws G2 clockwise and G3 the other way, around the centre I and J give', () => {
		for (const [code, sign] of [['G2', 1], ['G3', -1]]) {
			// Half a circle of radius 5 from (0, 0) to (10, 0)
			const drawn = moves(`M83\n${code} X10 Y0 I5 J0 E1`)
			expect(drawn.length).toBeGreaterThan(8)
			expect(drawn.at(-1).to).toEqual([10, 0, 0])
			drawn.forEach(({ to }) => expect(Math.hypot(to[0] - 5, to[1])).toBeCloseTo(5, 2))
			expect(Math.sign(drawn[Math.floor(drawn.length / 2)].to[1])).toBe(sign)
		}
	})

	it('draws a full circle when the end is the start', () => {
		const drawn = moves('M83\nG2 I5 J0 E1')
		expect(drawn.at(-1).to).toEqual([0, 0, 0])
		expect(Math.max(...drawn.map(({ to }) => to[0]))).toBeCloseTo(10, 1)
	})

	it('finds the centre from a radius, the long way round when it is negative', () => {
		const short = radii('M83\nG3 X5 Y5 R5 E1', 0, 5)
		const long = radii('M83\nG3 X5 Y5 R-5 E1', 5, 0)
		short.forEach((r) => expect(r).toBeCloseTo(5, 2))
		long.forEach((r) => expect(r).toBeCloseTo(5, 2))
		expect(long.length).toBeGreaterThan(short.length * 2)
	})

	it('climbs along a helix', () => {
		const heights = moves('M83\nG2 X0 Y0 Z1 I5 E1').map(({ to }) => to[2])
		expect(heights).toEqual([...heights].sort((a, b) => a - b))
		expect(heights.at(-1)).toBe(1)
	})

	it('draws arcs in the other planes', () => {
		moves('G18\nG2 X10 Z0 I5 K0').forEach(({ to }) => {
			expect(to[1]).toBe(0)
			expect(Math.hypot(to[0] - 5, to[2])).toBeCloseTo(5, 2)
		})
	})

	it('draws a straight line for an arc without a centre', () => {
		expect(ends('M83\nG2 X10 E1')).toEqual([[10, 0, 0]])
	})
})

it('draws a cube sliced by PrusaSlicer whole', () => {
	const text = readFileSync(path.resolve('tests/fixtures/gcode/mini-cube.gcode'), 'utf8')
	const printed = moves(text).filter(({ from, to }) => [from, to].every(([x, y]) => x > 118 && x < 132 && y > 98 && y < 112))
	// 31 layers of 0.2 mm, the last at 6.2 (the file's own max_layer_z)
	const heights = [...new Set(printed.map(({ z }) => z))]
	expect(heights).toHaveLength(31)
	expect(Math.max(...heights)).toBeCloseTo(6.2)
	// The outline of every layer goes all the way round the 12.5 mm cube; the first is
	// drawn in a little, for the elephant's foot
	for (const height of heights) {
		const xs = printed.filter(({ z }) => z === height).flatMap(({ from, to }) => [from[0], to[0]])
		expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(11.5)
	}
})
