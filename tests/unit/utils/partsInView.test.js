/**
 * Which parts a view link shows. Every mesh, line and points of a model is numbered in the
 * order the file holds them, and a link says, in runs along those numbers, which are drawn.
 * The numbers are fixed the first time they are asked for, so grouping an IFC model by
 * storey afterwards does not change them, and the light viewer, which never groups, numbers
 * the same file the same way.
 */
import * as THREE from 'three'
import { applyPartsShown, captureChosen, capturePartsShown, flagsOf, hidePartsOf, MAX_LINKED_CHOSEN, partNumbers, rowsChosen, runsOf } from '../../../src/utils/partsInView.js'
import { createPartsModel, createPartsVisibility, NOT_DRAWN_LAYER } from '../../../src/utils/partsTree.js'
import { withViewerHiddenShown } from '../../../src/utils/viewerHidden.js'

const mesh = (name) => {
	const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
	m.name = name
	return m
}
const group = (name, ...children) => {
	const g = new THREE.Group()
	g.name = name
	children.forEach((child) => g.add(child))
	return g
}

/** Scene > [ Housing > [Lid, Base], Bolt, Light ] */
function model() {
	const lid = mesh('Lid')
	const base = mesh('Base')
	const housing = group('Housing', lid, base)
	const bolt = mesh('Bolt')
	const root = group('Scene', housing, bolt, new THREE.PointLight())
	return { root, housing, lid, base, bolt }
}

/** @return {string[]} The names of the parts drawn, as a camera on layer 0 would see them */
function drawn(root) {
	const names = []
	root.traverseVisible((node) => {
		if (node.isMesh && node.layers.isEnabled(0)) names.push(node.name)
	})
	return names
}

describe('numbering', () => {
	test('numbers what draws, in the order the file holds it', () => {
		const { root, lid, base, bolt } = model()
		expect(partNumbers(root)).toEqual([lid, base, bolt])
	})

	test('keeps the numbers once given, though the model is regrouped after', () => {
		const { root, lid, base, bolt, housing } = model()
		partNumbers(root)
		// As an IFC model is grouped by storey when Parts first lists it
		const storey = group('Level 1', bolt, lid)
		root.add(storey)
		housing.removeFromParent()
		expect(partNumbers(root)).toEqual([lid, base, bolt])
	})
})

describe('runs', () => {
	test('alternate drawn and hidden, starting with drawn', () => {
		expect(runsOf([true, true, false, true])).toEqual([2, 1, 1])
		expect(runsOf([false, false, true])).toEqual([0, 2, 1])
		expect(runsOf([true, true])).toEqual([2])
	})

	test('read back into the same flags', () => {
		for (const flags of [[true, false, false, true, true], [false], [false, true, false]]) {
			expect(flagsOf(runsOf(flags), flags.length)).toEqual(flags)
		}
	})

	test('that do not add up to the count are not read', () => {
		expect(flagsOf([1, 1], 3)).toBeNull()
		expect(flagsOf([2, 2], 3)).toBeNull()
	})
})

describe('what a view shows', () => {
	test('nothing to say while everything is drawn', () => {
		expect(capturePartsShown(model().root)).toBeNull()
	})

	test('a hidden group hides everything in it', () => {
		const { root, housing } = model()
		housing.visible = false
		expect(capturePartsShown(root)).toEqual({ count: 3, runs: [0, 2, 1] })
	})

	test('a mesh whose own geometry is not drawn counts as hidden, and what it holds as shown', () => {
		const { root, bolt } = model()
		const nut = mesh('Nut')
		bolt.add(nut)
		bolt.layers.set(NOT_DRAWN_LAYER)
		// Lid, Base, Bolt, Nut
		expect(capturePartsShown(root)).toEqual({ count: 4, runs: [2, 1, 1] })
	})
})

describe('hiding what a link hides, without the Parts panel', () => {
	test('hides the parts the link has hidden, and puts them back', () => {
		const { root } = model()
		const showAll = hidePartsOf(root, { count: 3, runs: [1, 1, 1] })
		expect(drawn(root)).toEqual(['Lid', 'Bolt'])
		showAll()
		expect(drawn(root)).toEqual(['Lid', 'Base', 'Bolt'])
	})

	test('hides a part in a group of more parts than a call can take', () => {
		const geometry = new THREE.BoxGeometry(1, 1, 1)
		const material = new THREE.MeshBasicMaterial()
		const root = new THREE.Group()
		for (let i = 0; i < 200000; i++) {
			root.add(new THREE.Mesh(geometry, material))
		}
		hidePartsOf(root, { count: 200000, runs: [199999, 1] })
		expect(root.children[199999].visible).toBe(false)
		expect(root.children[0].visible).toBe(true)
	})

	test('hides a whole group with nothing shown in it at the group', () => {
		const { root, housing } = model()
		hidePartsOf(root, { count: 3, runs: [0, 2, 1] })
		expect(housing.visible).toBe(false)
		expect(drawn(root)).toEqual(['Bolt'])
	})

	test('leaves out a mesh\'s own geometry when a part it holds is shown', () => {
		const { root, bolt } = model()
		bolt.add(mesh('Nut'))
		const showAll = hidePartsOf(root, { count: 4, runs: [0, 3, 1] })
		expect(drawn(root)).toEqual(['Nut'])
		showAll()
		expect(drawn(root)).toEqual(['Lid', 'Base', 'Bolt', 'Nut'])
	})

	test('an export still has every part', () => {
		const { root } = model()
		hidePartsOf(root, { count: 3, runs: [0, 2, 1] })
		const names = withViewerHiddenShown(root, () => drawn(root))
		expect(names).toEqual(['Lid', 'Base', 'Bolt'])
	})

	test('does nothing for a file that has changed since the link was made', () => {
		const { root } = model()
		expect(hidePartsOf(root, { count: 4, runs: [1, 3] })).toBeNull()
		expect(drawn(root)).toEqual(['Lid', 'Base', 'Bolt'])
	})
})

describe('the Parts panel, as the link\'s sender left it', () => {
	/** Scene > Assembly > [ Housing > [Lid, Base], Bolt, Shaft > Gear ] */
	function assembly() {
		const root = group('Scene', group('Assembly',
			group('Housing', mesh('Lid'), mesh('Base')),
			mesh('Bolt'),
			group('Shaft', mesh('Gear'))))
		root.updateMatrixWorld(true)
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const row = (label) => {
			const [housing, bolt, shaft] = model.topLevel()
			const [lid, base] = model.childrenOf(housing)
			return { Housing: housing, Bolt: bolt, Shaft: shaft, Lid: lid, Base: base }[label]
		}
		return { root, model, visibility, row }
	}

	/** What the sender shows, opened by someone else: a second copy of the same file. */
	function sendAndOpen(arrange) {
		const sender = assembly()
		arrange(sender)
		const shown = capturePartsShown(sender.root)
		const receiver = assembly()
		const changed = applyPartsShown(receiver.model, receiver.visibility, shown)
		return { sender, receiver, changed }
	}

	test('an isolated part is isolated again', () => {
		const { receiver, changed } = sendAndOpen(({ visibility, row }) => visibility.isolate(row('Lid')))
		expect(changed).toBe(true)
		expect(receiver.visibility.isolatedId).toBe(receiver.row('Lid').id)
		expect(drawn(receiver.root)).toEqual(['Lid'])
	})

	test('hidden parts are hidden again, each on its own row', () => {
		const { receiver } = sendAndOpen(({ visibility, row }) => {
			visibility.setHidden(row('Base'), true)
			visibility.setHidden(row('Shaft'), true)
		})
		expect(receiver.visibility.isolatedId).toBeNull()
		expect(receiver.visibility.isHidden(receiver.row('Base'))).toBe(true)
		expect(receiver.visibility.isHidden(receiver.row('Shaft'))).toBe(true)
		expect(drawn(receiver.root)).toEqual(['Lid', 'Bolt'])
	})

	test('a part hidden inside an isolated one stays hidden', () => {
		const { receiver } = sendAndOpen(({ visibility, row }) => {
			visibility.isolate(row('Housing'))
			visibility.setHidden(row('Base'), true)
		})
		// Isolating Lid shows the same: the panel says it the shortest way
		expect(receiver.visibility.isolatedId).toBe(receiver.row('Lid').id)
		expect(drawn(receiver.root)).toEqual(['Lid'])
	})

	test('an isolated group is isolated again, whole', () => {
		const { receiver } = sendAndOpen(({ visibility, row }) => visibility.isolate(row('Housing')))
		expect(receiver.visibility.isolatedId).toBe(receiver.row('Housing').id)
		expect(drawn(receiver.root)).toEqual(['Lid', 'Base'])
	})

	test('everything hidden is everything hidden', () => {
		const { receiver } = sendAndOpen(({ visibility, model }) => {
			model.topLevel().forEach((record) => visibility.setHidden(record, true))
		})
		expect(drawn(receiver.root)).toEqual([])
	})

	test('Show all puts every part back', () => {
		const { receiver } = sendAndOpen(({ visibility, row }) => visibility.isolate(row('Gear') ?? row('Shaft')))
		receiver.visibility.showAll()
		expect(drawn(receiver.root)).toEqual(['Lid', 'Base', 'Bolt', 'Gear'])
	})

	test('a file that has changed since the link was made is left as it is', () => {
		const sender = assembly()
		sender.visibility.isolate(sender.row('Lid'))
		const shown = capturePartsShown(sender.root)
		const receiver = assembly()
		receiver.root.children[0].add(mesh('Washer'))
		expect(applyPartsShown(receiver.model, receiver.visibility, shown)).toBeNull()
		expect(drawn(receiver.root)).toEqual(['Lid', 'Base', 'Bolt', 'Gear', 'Washer'])
	})
})

describe('several parts isolated inside a mesh, as the link\'s sender left them', () => {
	/**
	 * Scene > [ Body > [Wheel, Door, Hood], Bolt ], Body a mesh, as a glTF export often has
	 * it; or, with `alone`, Scene > Body, whose rows are then Wheel, Door and Hood.
	 */
	function car({ alone = false } = {}) {
		const body = mesh('Body')
		body.add(mesh('Wheel'), mesh('Door'), mesh('Hood'))
		const root = alone ? group('Scene', body) : group('Scene', body, mesh('Bolt'))
		root.updateMatrixWorld(true)
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const row = (label) => {
			const find = (records) => {
				for (const record of records) {
					if (record.label === label) return record
					if (record.expandable) {
						const inside = find(model.childrenOf(record))
						if (inside) return inside
					}
				}
				return null
			}
			return find(model.topLevel())
		}
		return { root, model, visibility, row }
	}

	function sendAndOpen(options, arrange) {
		const sender = car(options)
		arrange(sender)
		const shown = capturePartsShown(sender.root)
		const receiver = car(options)
		applyPartsShown(receiver.model, receiver.visibility, shown)
		return { sender, receiver }
	}

	test('two parts of a mesh row are isolated again, the mesh not drawn', () => {
		const { sender, receiver } = sendAndOpen({}, ({ visibility, row }) => visibility.isolate([row('Wheel'), row('Door')]))
		expect(drawn(sender.root)).toEqual(['Wheel', 'Door'])
		expect(drawn(receiver.root)).toEqual(['Wheel', 'Door'])
		expect(receiver.visibility.isolatedIds).toEqual([receiver.row('Wheel').id, receiver.row('Door').id])
	})

	test('two parts of a model whose top is one mesh are isolated again, the mesh not drawn', () => {
		const { sender, receiver } = sendAndOpen({ alone: true }, ({ visibility, row }) => visibility.isolate([row('Wheel'), row('Door')]))
		expect(drawn(sender.root)).toEqual(['Wheel', 'Door'])
		expect(drawn(receiver.root)).toEqual(['Wheel', 'Door'])
	})

	test('a mesh drawn with one of its parts hidden stays drawn, and nothing is isolated', () => {
		const { receiver } = sendAndOpen({}, ({ visibility, row }) => visibility.setHidden(row('Hood'), true))
		expect(drawn(receiver.root)).toEqual(['Body', 'Wheel', 'Door', 'Bolt'])
		expect(receiver.visibility.isolatedIds).toEqual([])
	})
})

describe('the rows chosen, as a link names them', () => {
	/** Scene > [ Housing > [Lid, Base], Bolt, Body (a mesh) > [Wheel, Door], Light ] */
	function assembly() {
		const body = mesh('Body')
		body.add(mesh('Wheel'), mesh('Door'))
		const root = group('Scene', group('Housing', mesh('Lid'), mesh('Base')), mesh('Bolt'), body, new THREE.PointLight())
		root.updateMatrixWorld(true)
		const model = createPartsModel(root)
		const row = (label) => {
			const top = model.topLevel()
			const named = (rows) => rows.find((each) => each.label === label)
			return named(top) ?? top.map((each) => named(model.childrenOf(each))).find(Boolean)
		}
		return { root, model, row }
	}
	const chosenIn = (sender, labels) => captureChosen(sender.root, labels.map(sender.row), (record) => sender.model.renderablesOf(record))

	test('names each row by the numbers of its parts, as runs, the parts in it first', () => {
		const sender = assembly()
		// Lid 0, Base 1, Bolt 2, Body 3, Wheel 4, Door 5
		expect(chosenIn(sender, ['Housing', 'Bolt', 'Wheel'])).toEqual({ count: 6, rows: [[2], [0, 2, 1], [0, 4, 1]] })
		expect(chosenIn(sender, [])).toBeNull()
	})

	test('finds the same rows in another copy of the file, in the order chosen', () => {
		const chosen = chosenIn(assembly(), ['Wheel', 'Housing', 'Body'])
		const receiver = assembly()

		expect(rowsChosen(receiver.model, chosen).map((record) => record.label)).toEqual(['Wheel', 'Housing', 'Body'])
	})

	test('a set of parts no one row is, is left out, and the rest are found', () => {
		const receiver = assembly()
		// Lid and Bolt: in no row together alone
		const chosen = { count: 6, rows: [[1, 1, 1], [0, 2, 1]] }

		expect(rowsChosen(receiver.model, chosen).map((record) => record.label)).toEqual(['Bolt'])
	})

	test('a file with other parts than the link was made for chooses nothing', () => {
		expect(rowsChosen(assembly().model, { count: 7, rows: [[0, 2, 1]] })).toBeNull()
	})

	test('a model grouped after it was numbered, as Parts groups an IFC model, finds its rows by the file\'s order', () => {
		const chosen = chosenIn(assembly(), ['Bolt', 'Lid'])
		const receiver = assembly()
		partNumbers(receiver.root)
		// Regrouped: Bolt moved into a new storey before the list is made
		const bolt = receiver.root.getObjectByName('Bolt')
		receiver.root.add(group('Level 1', bolt))
		const regrouped = createPartsModel(receiver.root)

		const found = rowsChosen(regrouped, chosen)
		expect(found.map((record) => regrouped.renderablesOf(record).map((node) => node.name))).toEqual([['Bolt'], ['Lid']])
	})
})

describe('the rows chosen, kept to what a link can carry and quick to find', () => {
	/** 400 parts side by side */
	function flat() {
		const root = group('Scene', ...Array.from({ length: 400 }, (_, i) => mesh(`Part ${i}`)))
		const model = createPartsModel(root)
		return { root, model }
	}

	test('a choice too long for a link to carry is left out of it, not the rest of the view', () => {
		const { root, model } = flat()
		const every = (step, rows) => rows.filter((_, i) => i % step === 0)
		const renderables = (record) => model.renderablesOf(record)

		// Every other part: a row of four numbers each, past what a web server takes in a URL
		expect(captureChosen(root, every(2, model.topLevel()), renderables)).toBeNull()
		const few = captureChosen(root, every(20, model.topLevel()), renderables)
		expect(few.rows).toHaveLength(20)
		expect(few.rows.reduce((sum, runs) => sum + 1 + runs.length, 1)).toBeLessThanOrEqual(MAX_LINKED_CHOSEN)
	})

	test('a row holding more parts than the set is not walked, and each row is found from its own parts once', () => {
		// Scene > [ Assembly > [400 parts], Stand ]: the assembly is a row around each part
		const nested = () => {
			const root = group('Scene', group('Assembly', ...Array.from({ length: 400 }, (_, i) => mesh(`Part ${i}`))), mesh('Stand'))
			return { root, model: createPartsModel(root) }
		}
		const sent = nested()
		const inside = sent.model.childrenOf(sent.model.topLevel()[0])
		const chosen = captureChosen(sent.root, [inside[7], inside[300]], (record) => sent.model.renderablesOf(record))
		const { model } = nested()
		const renderablesOf = jest.spyOn(model, 'renderablesOf')
		const pathTo = jest.spyOn(model, 'pathTo')

		const found = rowsChosen(model, chosen)

		expect(found.map((record) => record.label)).toEqual(['Part 7', 'Part 300'])
		expect(pathTo).toHaveBeenCalledTimes(2)
		// Each part's own row only: the model's root row is never traversed
		expect(renderablesOf.mock.calls.every(([record]) => record.parts === 1)).toBe(true)
	})
})
