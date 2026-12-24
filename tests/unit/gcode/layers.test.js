/**
 * What the layers of a toolpath are when the height changes while printing or cutting: a
 * vase's spiral, a scarf seam's ramps, a relief. Each layer is an object to draw and a stop
 * of the layer slider, so one for each move made both useless.
 */
import { readToolpath } from '../../../src/gcode/toolpath.js'

const turn = (n, of, r = 20) => `X${(r * Math.cos(2 * Math.PI * n / of)).toFixed(3)} Y${(r * Math.sin(2 * Math.PI * n / of)).toFixed(3)}`

/** A solid base of two layers, then a wall that climbs all the way round, as spiral vase mode prints it. */
function vase({ turns, moves = 200, mark = () => '' }) {
	const lines = ['M83']
	for (let layer = 0; layer < 2; layer++) {
		lines.push(mark(layer), `G1 Z${(0.2 * (layer + 1)).toFixed(1)}`, ...Array.from({ length: moves }, (_, n) => `G1 ${turn(n, moves)} E.1`))
	}
	for (let layer = 2; layer < turns; layer++) {
		lines.push(mark(layer))
		for (let n = 1; n <= moves; n++) {
			lines.push(`G1 ${turn(n, moves)} Z${(0.2 * (layer + n / moves)).toFixed(3)} E.1`)
		}
	}
	return lines.filter(Boolean).join('\n')
}

/** Walls whose loops start by ramping up to the layer's height, OrcaSlicer's scarf joint seam. */
function scarf({ layers, walls = 4, mark = () => '' }) {
	const lines = ['M83']
	for (let layer = 0; layer < layers; layer++) {
		lines.push(mark(layer))
		for (let wall = 0; wall < walls; wall++) {
			lines.push(`G1 X${20 - wall} Y0 Z${(0.2 * layer).toFixed(3)} F9000`)
			for (let step = 1; step <= 10; step++) {
				lines.push(`G1 ${turn(step, 200, 20 - wall)} Z${(0.2 * layer + 0.02 * step).toFixed(3)} E.1`)
			}
			for (let n = 20; n <= 200; n += 10) {
				lines.push(`G1 ${turn(n, 200, 20 - wall)} E.1`)
			}
		}
	}
	return lines.filter(Boolean).join('\n')
}

const segments = (layers) => layers.reduce((sum, { positions }) => sum + positions.length / 6, 0)
const heights = (layers) => layers.map(({ z }) => Math.round(z * 1000) / 1000)
const upTo = (count) => Array.from({ length: count }, (_, i) => Math.round((i + 1) * 200) / 1000)

const SLICERS = {
	'PrusaSlicer and OrcaSlicer': (layer) => `;LAYER_CHANGE\n;Z:${(0.2 * (layer + 1)).toFixed(1)}\n;HEIGHT:0.2`,
	'Bambu Studio': (layer) => `; CHANGE_LAYER\n; Z_HEIGHT: ${(0.2 * (layer + 1)).toFixed(1)}\n; LAYER_HEIGHT: 0.2`,
	Cura: (layer) => `;LAYER:${layer}`,
	Simplify3D: (layer) => `; layer ${layer + 1}, Z = ${(0.2 * (layer + 1)).toFixed(3)}`,
}

describe.each(Object.entries(SLICERS))('a file with the layers %s marks', (_, mark) => {
	it('has a layer for each turn of a vase', () => {
		const { layers } = readToolpath(vase({ turns: 50, mark }))
		expect(heights(layers)).toEqual(upTo(50))
		expect(segments(layers)).toBe(50 * 200)
	})

	it('has one for each layer of walls with scarf seams', () => {
		const { layers } = readToolpath(scarf({ layers: 200, mark }))
		expect(heights(layers)).toEqual(upTo(200))
		expect(segments(layers)).toBe(200 * 4 * 29)
	})
})

describe('a file without layer marks', () => {
	it('has a layer for each turn of a vase, by the height it climbs', () => {
		const { layers } = readToolpath(vase({ turns: 50 }))
		expect(heights(layers)).toEqual(upTo(50))
	})

	it('has one for each layer of walls with scarf seams', () => {
		expect(heights(readToolpath(scarf({ layers: 50 })).layers)).toEqual(upTo(50))
	})

	it('has one for each layer that starts by climbing into it, however thin', () => {
		const layer = (n) => `G1 X0 Y0 Z${(0.1 * n).toFixed(1)} E.1\n${Array.from({ length: 20 }, (_, i) => `G1 ${turn(i, 20)} E.1`).join('\n')}`
		const { layers } = readToolpath(`M83\n${Array.from({ length: 100 }, (_, i) => layer(i + 1)).join('\n')}`)
		expect(heights(layers)).toEqual(upTo(100).map((z) => Math.round(z * 500) / 1000))
	})

	it('has a layer for each turn of a vase whose heights are rounded', () => {
		const text = vase({ turns: 50 }).replace(/Z(\d+\.\d{3})/g, (_, z) => `Z${Number(z).toFixed(2)}`)
		expect(readToolpath(text).layers.length).toBeLessThan(60)
	})

	it('keeps a layer of a single move', () => {
		const text = `M83\n${Array.from({ length: 1000 }, (_, i) => `G1 Z${(0.1 * (i + 1)).toFixed(1)}\nG1 X${i % 2 ? 0 : 10} E1`).join('\n')}`
		expect(readToolpath(text).layers).toHaveLength(1000)
	})
})

it('starts a layer at each object printed one by one, marked from the first again', () => {
	const object = (x) => [0, 1, 2].map((layer) => `;LAYER:${layer}\nG0 X${x} Z${0.2 * (layer + 1)}\nG1 X${x + 5} E1`).join('\n')
	expect(heights(readToolpath(`M83\n${object(0)}\n${object(50)}`).layers)).toEqual([0.2, 0.4, 0.6, 0.2, 0.4, 0.6])
})

it('keeps what is printed before the first mark, a purge line, as it was', () => {
	const { layers } = readToolpath(`M83\nG1 Z.3\nG1 X100 E9\n${[0, 1].map((n) => `;LAYER:${n}\nG1 Z${0.2 * (n + 1)}\nG1 X${n} E1`).join('\n')}`)
	expect(heights(layers)).toEqual([0.3, 0.2, 0.4])
})

it('goes by the heights when a file has a single mark', () => {
	const { layers } = readToolpath('M83\n;LAYER:0\nG1 Z.2\nG1 X5 E1\nG1 Z.4\nG1 X0 E1\nG1 Z.6\nG1 X5 E1')
	expect(heights(layers)).toEqual([0.2, 0.4, 0.6])
})

it('keeps the kind of each move with it', () => {
	const mark = (layer) => `;LAYER:${layer}\n;TYPE:${layer % 2 ? 'FILL' : 'WALL-OUTER'}`
	const { layers } = readToolpath(vase({ turns: 10, mark }))
	layers.forEach(({ positions, kinds }, i) => {
		expect(kinds).toHaveLength(positions.length / 6)
		expect(new Set(kinds)).toEqual(new Set([i % 2 ? 4 : 1]))
	})
})

describe('cutting', () => {
	const relief = (side) => {
		const lines = ['G21 G90', 'G0 Z5']
		for (let y = 0; y < side; y++) {
			for (let x = 0; x < side; x++) {
				lines.push(`G1 X${x} Y${y} Z${(-2 - Math.sin(x / 7) * Math.cos(y / 5)).toFixed(4)}`)
			}
		}
		return lines.join('\n')
	}

	it('takes a relief in batches, which have no height of their own', () => {
		const { layers } = readToolpath(relief(100))
		expect(layers.length).toBeGreaterThan(10)
		expect(layers.length).toBeLessThan(60)
		expect(segments(layers)).toBe(100 * 100)
		expect(new Set(layers.map(({ z }) => z))).toEqual(new Set([null]))
	})

	it('keeps the depths of a plunge for each contour, however many', () => {
		const contour = (n) => [1, 2, 3].map((depth) => `G0 X${n} Y0\nG1 Z-${depth}\nG1 Y10\nG0 Z5`).join('\n')
		expect(heights(readToolpath(`G21 G90\n${Array.from({ length: 200 }, (_, n) => contour(n)).join('\n')}`).layers).slice(-3)).toEqual([-1, -2, -3])
	})

	it('keeps the passes of a pocket, each at its depth', () => {
		const pass = (depth) => `G0 X0 Y0\nG1 Z-${depth}\nG1 X10\nG1 Y10\nG1 X0\nG1 Y0\nG0 Z5`
		expect(heights(readToolpath(`G21 G90\n${[1, 2, 3].map(pass).join('\n')}`).layers)).toEqual([-1, -2, -3])
	})

	// Down to each depth on a slope, as one straight move or a helix of many, then round the part
	const ramped = ({ parts, passes, ramp, moves }) => {
		const lines = ['G21 G90', 'G0 Z5']
		for (let part = 0; part < parts; part++) {
			lines.push(`G0 X${part * 50} Y0`, 'G1 Z0')
			for (let pass = 1; pass <= passes; pass++) {
				for (let n = 1; n <= ramp; n++) {
					const [x, y] = turn(n, 36, 5).match(/-?[\d.]+/g).map(Number)
					lines.push(`G1 X${(part * 50 + x).toFixed(3)} Y${y} Z${(1 - pass - n / ramp).toFixed(4)}`)
				}
				for (let n = 1; n <= moves; n++) {
					const [x, y] = turn(n, moves).match(/-?[\d.]+/g).map(Number)
					lines.push(`G1 X${(part * 50 + x).toFixed(3)} Y${y}`)
				}
			}
			lines.push('G0 Z5')
		}
		return lines.join('\n')
	}

	it('keeps the passes of a pocket entered by a helix, each at its depth', () => {
		const { layers } = readToolpath(ramped({ parts: 1, passes: 20, ramp: 36, moves: 60 }))
		expect(heights(layers.filter(({ z }) => z !== null))).toEqual(Array.from({ length: 20 }, (_, i) => -1 - i))
		expect(layers.length).toBeLessThan(50)
		expect(segments(layers)).toBe(1 + 20 * 96)
	})

	it('keeps the passes of many parts, each entered by a ramp', () => {
		const { layers } = readToolpath(ramped({ parts: 220, passes: 3, ramp: 1, moves: 4 }))
		expect(heights(layers).filter((z) => z < 0)).toEqual(Array.from({ length: 220 }, () => [-1, -2, -3]).flat())
	})

	it('takes a relief with rounded heights and flat ground in batches too', () => {
		const lines = ['G21 G90', 'G0 Z5']
		for (let y = 0; y < 200; y++) {
			for (let n = 0; n < 200; n++) {
				const x = y % 2 ? 199 - n : n
				lines.push(`G1 X${x} Y${y} Z${Math.min(-2, -3 + 2 * Math.sin(x / 30) * Math.cos(y / 30)).toFixed(1)}`)
			}
		}
		const { layers } = readToolpath(lines.join('\n'))
		expect(segments(layers)).toBe(200 * 200)
		expect(layers.length).toBeLessThan(500)
	})
})
