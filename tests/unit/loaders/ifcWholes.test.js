/**
 * Following a piece of an IFC file up to what holds it ends, whatever the file says.
 */
import { wholesOf } from '../../../src/loaders/ifcWholes.js'

it('gives a space to the storey it is a piece of, and nothing to the project', () => {
	const containerOf = new Map()
	const wholeOf = wholesOf([40, 5], containerOf, new Map([[40, 17], [17, 15], [5, 1]]), (id) => (id === 1 ? 'none' : 'place'))

	expect([...containerOf]).toEqual([[40, 17]])
	expect(wholeOf.size).toBe(0)
})

it('makes no circle, and no chain too long to walk, whichever piece it starts from', () => {
	const pieceOf = new Map(Array.from({ length: 5000 }, (_, i) => [i, i + 1]))
	pieceOf.set(5000, 0)
	for (const ids of [[...pieceOf.keys()], [...pieceOf.keys()].reverse(), [2500, ...pieceOf.keys()]]) {
		const wholeOf = wholesOf(ids, new Map(), pieceOf, () => 'whole')
		let longest = 0
		for (const start of ids) {
			let steps = 0
			for (let at = start; wholeOf.has(at) && steps < 100; at = wholeOf.get(at)) {
				steps++
			}
			longest = Math.max(longest, steps)
		}
		expect(longest).toBeLessThanOrEqual(16)
	}
})
