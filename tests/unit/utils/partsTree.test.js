/**
 * The tree of a model's parts, and what hiding and isolating do to the scene: how a node
 * with no name is called, how a chain of single-child nodes becomes one row, that the tree
 * is made as it is opened, and that hiding is the model's own `visible` flag, which render
 * modes and Exploded view leave alone and Show all puts back as the file had it.
 */
import * as THREE from 'three'
import {
	chainLabel,
	createPartsModel,
	createPartsVisibility,
	ifcElementOf,
	ifcTypesOf,
	rhinoLayersOf,
	isGenericName,
	partLabel,
	SEARCH_LIMIT,
} from '../../../src/utils/partsTree.js'
import { withViewerHiddenShown } from '../../../src/utils/viewerHidden.js'
import { applyIfcStructure } from '../../../src/loaders/ifcStructure.js'
import { useRenderMode } from '../../../src/composables/useRenderMode.js'
import { useExplodedView } from '../../../src/composables/useExplodedView.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// jsdom has no 2D canvas, which Clay mode draws its matcap on
beforeAll(() => {
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

const mesh = (name = '', material = new THREE.MeshBasicMaterial()) => {
	const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)
	m.name = name
	return m
}
const group = (name = '', ...children) => {
	const g = new THREE.Group()
	g.name = name
	children.forEach((child) => g.add(child))
	return g
}

/**
 * Scene > Assembly > [ Housing > [Lid, Base], Bolt, Shaft > Gear ]
 * `Shaft` holds one thing, so it and `Gear` are one row.
 */
function assembly() {
	const lid = mesh('Lid')
	const base = mesh('Base')
	const housing = group('Housing', lid, base)
	const bolt = mesh('Bolt')
	const gear = mesh('Gear')
	const shaft = group('Shaft', gear)
	const root = group('Scene', group('Assembly', housing, bolt, shaft))
	root.updateMatrixWorld(true)
	return { root, housing, lid, base, bolt, shaft, gear }
}

describe('names', () => {
	it('treats what a loader makes up as no name', () => {
		for (const generic of ['', '  ', 'Mesh', 'Mesh_3', 'Mesh.001', 'mesh_3_instance_0', 'Group', 'Object3D', 'Node', 'Scene', 'RootNode', 'defaultobject']) {
			expect(isGenericName(generic)).toBe(true)
		}
		for (const real of ['Housing', 'Bolt M8', 'Cube.001', 'Meshing plate', 'IFC_12_34']) {
			expect(isGenericName(real)).toBe(false)
		}
		expect(isGenericName(undefined)).toBe(true)
	})

	it('uses the node\'s own name when it has one', () => {
		expect(partLabel(mesh('Housing'), 4)).toEqual({ label: 'Housing', secondary: '', named: true })
	})

	it('calls an unnamed mesh "Mesh" and its place, and an unnamed group "Group" and its place', () => {
		expect(partLabel(mesh(''), 3)).toMatchObject({ label: 'Mesh 3', named: false })
		expect(partLabel(mesh('Mesh_7'), 2)).toMatchObject({ label: 'Mesh 2', named: false })
		expect(partLabel(group(''), 5)).toMatchObject({ label: 'Group 5', named: false })
	})

	it('puts the material\'s name beside an unnamed mesh, when it has a real one', () => {
		const steel = new THREE.MeshBasicMaterial()
		steel.name = 'Brushed steel'
		expect(partLabel(mesh('', steel), 1)).toMatchObject({ label: 'Mesh 1', secondary: 'Brushed steel' })
		const generic = new THREE.MeshBasicMaterial()
		generic.name = 'Material.003'
		expect(partLabel(mesh('', generic), 1).secondary).toBe('Material.003')
		const unnamed = new THREE.MeshBasicMaterial()
		expect(partLabel(mesh('', unnamed), 1).secondary).toBe('')
	})

	it('names an IFC element by its name, with its type beside it, or by its type alone', () => {
		const wall = mesh('IFC_26_35')
		wall.userData.ifc = { expressID: 26, name: 'North wall', typeLabel: 'Wall' }
		expect(partLabel(wall, 1)).toEqual({ label: 'North wall', secondary: 'Wall', named: true })

		const anonymous = mesh('IFC_27_36')
		anonymous.userData.ifc = { expressID: 27, name: '', typeLabel: 'Slab' }
		expect(partLabel(anonymous, 1)).toEqual({ label: 'Slab', secondary: '', named: true })
	})

	it('writes a chain as its real names, outermost first, and passes over made-up ones', () => {
		const labels = [
			{ label: 'Assembly', secondary: '', named: true },
			{ label: 'Group 1', secondary: '', named: false },
			{ label: 'Bolt', secondary: 'Steel', named: true },
		]
		expect(chainLabel(labels)).toEqual({ label: 'Assembly › Bolt', secondary: 'Steel' })
	})

	it('does not repeat a name a node and its mesh share, and shortens a long chain', () => {
		const same = [{ label: 'Bolt', named: true, secondary: '' }, { label: 'Bolt', named: true, secondary: '' }]
		expect(chainLabel(same).label).toBe('Bolt')
		const long = ['A', 'B', 'C', 'D', 'E'].map((label) => ({ label, named: true, secondary: '' }))
		expect(chainLabel(long).label).toBe('A › … › E')
	})

	it('falls back to the first node\'s made-up label when nothing in the chain has a name', () => {
		const labels = [{ label: 'Group 2', secondary: '', named: false }, { label: 'Mesh 1', secondary: 'Steel', named: false }]
		expect(chainLabel(labels)).toEqual({ label: 'Group 2', secondary: 'Steel' })
	})
})

describe('the tree', () => {
	it('starts below the nodes that have only one thing in them', () => {
		const { root } = assembly()
		const model = createPartsModel(root)
		// Scene > Assembly has one child at each step: the first rows are Assembly's three
		expect(model.topLevel().map((row) => row.label)).toEqual(['Housing', 'Bolt', 'Shaft › Gear'])
	})

	it('makes a chain of single-child nodes one row, and a branch two', () => {
		const { root, housing, shaft, gear } = assembly()
		const model = createPartsModel(root)
		const [housingRow, boltRow, shaftRow] = model.topLevel()

		expect(housingRow.expandable).toBe(true)
		expect(boltRow.expandable).toBe(false)
		expect(shaftRow.chain).toEqual([shaft, gear])
		expect(shaftRow.expandable).toBe(false)
		expect(shaftRow.head).toBe(shaft)
		expect(housingRow.head).toBe(housing)
		expect(model.childrenOf(housingRow).map((row) => row.label)).toEqual(['Lid', 'Base'])
	})

	it('counts the parts in each row, and a model\'s lights and empty groups are not parts', () => {
		const { root, housing } = assembly()
		housing.add(new THREE.PointLight())
		housing.add(group('Empty'))
		const model = createPartsModel(root)
		expect(model.parts).toBe(4)
		expect(model.topLevel().map((row) => row.parts)).toEqual([2, 1, 1])
		expect(model.childrenOf(model.topLevel()[0])).toHaveLength(2)
	})

	it('opens on the parts themselves for a model that is one mesh', () => {
		const solo = mesh('Cube')
		const model = createPartsModel(group('Scene', solo))
		expect(model.topLevel().map((row) => row.label)).toEqual(['Cube'])
		expect(model.parts).toBe(1)
	})

	it('makes a row\'s children only when they are asked for', () => {
		const { root, lid } = assembly()
		const model = createPartsModel(root)
		const [housingRow] = model.topLevel()
		// The first rows exist; what is under Housing does not yet
		expect(model.get(housingRow.id)).toBe(housingRow)
		expect(model.get(lid.uuid)).toBeNull()
		model.childrenOf(housingRow)
		expect(model.get(lid.uuid)).not.toBeNull()
	})

	it('is made for a deep, wide model without overflowing the stack or making every row', () => {
		const root = new THREE.Group()
		let node = root
		for (let i = 0; i < 3000; i++) {
			const next = group(`Level ${i}`)
			node.add(next)
			node = next
		}
		for (let i = 0; i < 2000; i++) node.add(mesh(`Part ${i}`))
		const model = createPartsModel(root)
		expect(model.parts).toBe(2000)
		expect(model.topLevel()).toHaveLength(2000)
	})

	it('finds the row a picked mesh belongs to, with the rows above it', () => {
		const { root, lid, gear, bolt } = assembly()
		const model = createPartsModel(root)

		expect(model.pathTo(lid).map((row) => row.label)).toEqual(['Housing', 'Lid'])
		expect(model.pathTo(bolt).map((row) => row.label)).toEqual(['Bolt'])
		// Gear is inside the Shaft › Gear row
		expect(model.pathTo(gear).map((row) => row.label)).toEqual(['Shaft › Gear'])
		expect(model.pathTo(mesh('Elsewhere'))).toBeNull()
	})

	it('matches a dash in a name with any dash typed, as properties are matched', () => {
		const model = createPartsModel(group('Scene', mesh('Wall – 01'), mesh('W-8')))
		expect(model.search('wall - 01').matches.map((row) => row.label)).toEqual(['Wall – 01'])
		expect(model.search('W−8').matches.map((row) => row.label)).toEqual(['W-8'])
	})

	it('searches names and types across the whole tree as a flat list, up to a limit', () => {
		const { root } = assembly()
		const model = createPartsModel(root)
		expect(model.search('ba').matches.map((row) => row.label)).toEqual(['Base'])
		expect(model.search('  GEAR ').matches.map((row) => row.label)).toEqual(['Shaft › Gear'])
		expect(model.search('').matches).toEqual([])

		const wide = new THREE.Group()
		for (let i = 0; i < SEARCH_LIMIT + 50; i++) wide.add(mesh(`Bolt ${i}`))
		const result = createPartsModel(wide).search('bolt')
		expect(result.matches).toHaveLength(SEARCH_LIMIT)
		expect(result.truncated).toBe(true)
	})

	it('searches a row with more children than a call can take', () => {
		const geometry = new THREE.BoxGeometry(1, 1, 1)
		const material = new THREE.MeshBasicMaterial()
		const wide = new THREE.Group()
		for (let i = 0; i < 200000; i++) {
			const m = new THREE.Mesh(geometry, material)
			m.name = `Bolt ${i}`
			wide.add(m)
		}
		expect(createPartsModel(group('Scene', wide, mesh('Other'))).search('bolt 199999').matches.map((row) => row.label)).toEqual(['Bolt 199999'])
	})

	it('lists every mesh a row holds, to tint or to frame', () => {
		const { root, lid, base } = assembly()
		const model = createPartsModel(root)
		expect(model.renderablesOf(model.topLevel()[0])).toEqual([lid, base])
	})

	it('finds an IFC element in a row, innermost first', () => {
		const storey = group('Level 1')
		storey.userData.ifc = { expressID: 17, name: 'Level 1' }
		const wall = mesh('North wall')
		wall.userData.ifc = { expressID: 26 }
		storey.add(wall)
		const model = createPartsModel(group('Scene', storey, mesh('Other')))
		const [row] = model.topLevel()
		// Level 1 holds one element, so the two are one row, and the element is the part
		expect(row.chain).toEqual([storey, wall])
		expect(ifcElementOf(row)).toEqual({ expressID: 26 })
		expect(ifcElementOf(model.topLevel()[1])).toBeNull()
	})

	it('gives an IFC element made of others a row of its own, however few they are', () => {
		const element = (node, expressID) => {
			node.userData.ifc = { expressID, globalId: `G${expressID}` }
			return node
		}
		const slab = element(mesh('Slab A'), 101)
		const roof = element(group('Main roof', slab), 100)
		const storey = group('Level 1', roof)
		storey.userData.ifc = { expressID: 17, name: 'Level 1' }

		const model = createPartsModel(group('Scene', storey))
		const [row] = model.topLevel()
		expect(row.tail).toBe(roof)
		expect(ifcElementOf(row).expressID).toBe(100)
		expect(model.childrenOf(row).map((child) => child.head)).toEqual([slab])
		// A mesh picked in the view is the slab, not the roof
		expect(model.pathTo(slab).map((record) => record.tail)).toEqual([roof, slab])

		// A whole that is all a model has, and a wall that is one only in name: its own meshes
		const post = element(mesh('Post'), 102)
		const frame = createPartsModel(group('Scene', element(group('Frame', slab, post), 100)))
		expect(frame.topLevel().map((record) => record.label)).toEqual(['Frame'])
		const wall = createPartsModel(group('Scene', element(group('Wall', mesh('Wall (1/2)'), mesh('Wall (2/2)')), 26)))
		expect(wall.topLevel().map((record) => record.label)).toEqual(['Wall (1/2)', 'Wall (2/2)'])
	})
})

describe('hiding and isolating', () => {
	it('hides a row by hiding its node, and shows it again', () => {
		const { root, bolt } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const boltRow = model.topLevel()[1]

		expect(visibility.setHidden(boltRow, true)).toBe(true)
		expect(bolt.visible).toBe(false)
		expect(visibility.isHidden(boltRow)).toBe(true)
		expect(visibility.hiddenCount).toBe(1)

		expect(visibility.setHidden(boltRow, false)).toBe(true)
		expect(bolt.visible).toBe(true)
		expect(visibility.hiddenCount).toBe(0)
		// Nothing changed the second time
		expect(visibility.setHidden(boltRow, false)).toBe(false)
	})

	it('hides every node of a row that is a chain, and the whole row when its tail alone is hidden', () => {
		const { root, shaft, gear } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const shaftRow = model.topLevel()[2]

		visibility.setHidden(shaftRow, true)
		expect(shaft.visible).toBe(false)
		visibility.setHidden(shaftRow, false)
		expect(shaft.visible).toBe(true)
		expect(gear.visible).toBe(true)

		gear.visible = false
		expect(visibility.isHidden(shaftRow)).toBe(true)
	})

	it('hides what is inside a hidden row, and will not show a part inside one by itself', () => {
		const { root, housing, lid } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)

		visibility.setHidden(housingRow, true)
		expect(housing.visible).toBe(false)
		expect(visibility.isCoveredByAncestor(lidRow)).toBe(true)
		// Showing the lid would mean showing the housing, and the base with it
		expect(visibility.setHidden(lidRow, false)).toBe(false)
		expect(lid.visible).toBe(true)
		expect(housing.visible).toBe(false)
	})

	it('isolates a part: everything beside it, and beside what it is in, is hidden', () => {
		const { root, housing, lid, base, bolt, shaft } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)

		visibility.isolate(lidRow)

		expect(visibility.isolatedId).toBe(lidRow.id)
		expect(lid.visible).toBe(true)
		expect(housing.visible).toBe(true)
		expect(base.visible).toBe(false)
		expect(bolt.visible).toBe(false)
		expect(shaft.visible).toBe(false)
	})

	it('isolates a part inside a mesh without drawing that mesh: only its children show', () => {
		// As glTF exports often have it: the car's body is a mesh, and every other part is under it
		const wheel = mesh('Wheel')
		const door = mesh('Door')
		door.position.x = 5
		const body = mesh('Body')
		body.add(wheel, door)
		const root = group('', body)
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		// A model whose top is one mesh lists what is in it as its first rows
		const wheelRow = model.topLevel().find((row) => row.label === 'Wheel')
		const camera = new THREE.PerspectiveCamera()
		const drawn = (node) => node.visible && node.layers.test(camera.layers)

		visibility.isolate(wheelRow)

		// The body stays visible so the wheel under it is drawn, but its own geometry is not
		expect(body.visible).toBe(true)
		expect(drawn(body)).toBe(false)
		expect(drawn(wheel)).toBe(true)
		expect(door.visible).toBe(false)
		// and a click passes through it
		const raycaster = new THREE.Raycaster(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1))
		root.updateMatrixWorld(true)
		const hits = raycaster.intersectObject(root, true).map((hit) => hit.object.name)
		expect(hits.length).toBeGreaterThan(0)
		expect(new Set(hits)).toEqual(new Set(['Wheel']))

		// An export shows every part, the body's own geometry too
		const token = visibility.suspend()
		expect(drawn(body)).toBe(true)
		visibility.resume(token)
		expect(drawn(body)).toBe(false)

		visibility.unisolate()
		expect(drawn(body)).toBe(true)
		expect(drawn(door)).toBe(true)

		visibility.isolate(wheelRow)
		visibility.showAll()
		expect(drawn(body)).toBe(true)
		visibility.isolate(wheelRow)
		visibility.dispose()
		expect(drawn(body)).toBe(true)
	})

	it('draws a mesh that is isolated itself, children and all', () => {
		const wheel = mesh('Wheel')
		const body = mesh('Body')
		body.add(wheel, mesh('Hub'))
		const other = mesh('Other')
		const root = group('', body, other)
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const bodyRow = model.topLevel().find((row) => row.label === 'Body')
		const camera = new THREE.PerspectiveCamera()

		visibility.isolate(bodyRow)

		expect(body.visible && body.layers.test(camera.layers)).toBe(true)
		expect(wheel.visible).toBe(true)
		expect(other.visible).toBe(false)
	})

	it('puts back what was showing before when the isolation ends', () => {
		const { root, lid, base, bolt, shaft } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow, boltRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)

		// The user had hidden the bolt before isolating the lid
		visibility.setHidden(boltRow, true)
		visibility.isolate(lidRow)
		visibility.unisolate()

		expect(visibility.isolatedId).toBeNull()
		expect(lid.visible).toBe(true)
		expect(base.visible).toBe(true)
		expect(shaft.visible).toBe(true)
		expect(bolt.visible).toBe(false)
	})

	it('moves the isolation to another part without losing the state before the first', () => {
		const { root, bolt, shaft, housing } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [, boltRow, shaftRow] = model.topLevel()

		visibility.isolate(boltRow)
		visibility.isolate(shaftRow)
		expect(bolt.visible).toBe(false)
		expect(shaft.visible).toBe(true)
		expect(housing.visible).toBe(false)

		visibility.unisolate()
		expect(bolt.visible).toBe(true)
		expect(housing.visible).toBe(true)
		expect(shaft.visible).toBe(true)
	})

	it('brings back what the user had hidden inside the part that is isolated', () => {
		const { root, base } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow] = model.topLevel()
		const [, baseRow] = model.childrenOf(housingRow)

		visibility.setHidden(baseRow, true)
		visibility.isolate(housingRow)
		expect(base.visible).toBe(true)
	})

	it('Show all puts everything back as the model had it, including a part the file hid', () => {
		const { root, bolt, lid } = assembly()
		// The file itself hides the bolt, as FreeCAD does for a body it stored as hidden
		bolt.visible = false
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow, boltRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)

		visibility.setHidden(boltRow, false)
		expect(bolt.visible).toBe(true)
		visibility.setHidden(lidRow, true)
		visibility.isolate(housingRow)

		visibility.showAll()

		expect(lid.visible).toBe(true)
		expect(bolt.visible).toBe(false)
		expect(visibility.hiddenCount).toBe(0)
		expect(visibility.isolatedId).toBeNull()
	})

	it('shows everything while an export runs, and hides it again after the last export', () => {
		const { root, bolt } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		visibility.setHidden(model.topLevel()[1], true)

		const first = visibility.suspend()
		const second = visibility.suspend()
		expect(bolt.visible).toBe(true)
		visibility.resume(first)
		expect(bolt.visible).toBe(true)
		visibility.resume(second)
		expect(bolt.visible).toBe(false)
	})

	it('ignores an export\'s resume once its model has been replaced', () => {
		const { root, bolt } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		visibility.setHidden(model.topLevel()[1], true)
		const token = visibility.suspend()
		visibility.dispose()
		expect(bolt.visible).toBe(true)
		visibility.resume(token)
		expect(bolt.visible).toBe(true)
	})

	it('is recorded with the parts a viewer tool hides, so a thumbnail draws the whole model', () => {
		const { root, bolt } = assembly()
		const model = createPartsModel(root)
		createPartsVisibility(model).setHidden(model.topLevel()[1], true)

		let seen = null
		withViewerHiddenShown(root, () => { seen = bolt.visible })
		expect(seen).toBe(true)
		expect(bolt.visible).toBe(false)
	})

	it('stays hidden through every render mode', () => {
		const { root, bolt } = assembly()
		const model = createPartsModel(root)
		createPartsVisibility(model).setHidden(model.topLevel()[1], true)

		const renderMode = useRenderMode()
		renderMode.init(root)
		for (const mode of ['clay', 'normals', 'xray', 'standard']) {
			renderMode.setMode(mode)
			expect(bolt.visible).toBe(false)
		}
		renderMode.dispose()
	})

	it('stays hidden while Exploded view moves the parts', () => {
		const { root, lid, base, bolt } = assembly()
		lid.position.set(-2, 0, 0)
		base.position.set(2, 0, 0)
		bolt.position.set(0, 3, 0)
		root.updateMatrixWorld(true)
		const model = createPartsModel(root)
		createPartsVisibility(model).setHidden(model.topLevel()[1], true)

		const exploded = useExplodedView()
		exploded.init(root)
		exploded.toggle()
		exploded.setFactor(1)
		expect(bolt.visible).toBe(false)
		exploded.setFactor(0)
		exploded.toggle()
		expect(bolt.visible).toBe(false)
		exploded.dispose()
	})
})

describe('isolating several rows', () => {
	it('shows only the rows chosen, wherever they are, and puts everything back after', () => {
		const { root, housing, lid, base, bolt, shaft, gear } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow, boltRow, shaftRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)
		const before = [housing, lid, base, bolt, shaft, gear].map((node) => node.visible)

		visibility.isolate([lidRow, boltRow])

		expect([lid.visible, housing.visible, bolt.visible]).toEqual([true, true, true])
		expect([base.visible, shaft.visible]).toEqual([false, false])
		expect(visibility.isolatedIds).toEqual([lidRow.id, boltRow.id])
		expect(visibility.isIsolated(lidRow)).toBe(true)
		expect(visibility.isIsolated(boltRow)).toBe(true)
		expect(visibility.isIsolated(housingRow)).toBe(false)
		expect(visibility.isIsolated(shaftRow)).toBe(false)

		visibility.unisolate()
		expect([housing, lid, base, bolt, shaft, gear].map((node) => node.visible)).toEqual(before)
		expect(visibility.isolatedIds).toEqual([])
		expect(visibility.isolatedId).toBe(null)
	})

	it('takes a row inside another chosen row as part of it', () => {
		const { root, lid, base, bolt, shaft } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)

		visibility.isolate([lidRow, housingRow])

		expect([lid.visible, base.visible]).toEqual([true, true])
		expect([bolt.visible, shaft.visible]).toEqual([false, false])
		expect(visibility.isolatedIds).toEqual([housingRow.id])
		expect(visibility.isolatedId).toBe(housingRow.id)
	})

	it('brings back what the user hid inside each chosen row', () => {
		const { root, base, bolt } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow, boltRow] = model.topLevel()
		const baseRow = model.childrenOf(housingRow)[1]

		visibility.setHidden(baseRow, true)
		visibility.setHidden(boltRow, true)
		visibility.isolate([housingRow, boltRow])

		expect([base.visible, bolt.visible]).toEqual([true, true])
	})

	it('draws a mesh above the chosen rows without its own geometry', () => {
		const wheel = mesh('Wheel')
		const door = mesh('Door')
		const hood = mesh('Hood')
		const body = mesh('Body')
		body.add(wheel, door, hood)
		const root = group('', body)
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const row = (label) => model.topLevel().find((entry) => entry.label === label)
		const camera = new THREE.PerspectiveCamera()
		const drawn = (node) => node.visible && node.layers.test(camera.layers)

		visibility.isolate([row('Wheel'), row('Door')])

		expect([drawn(body), drawn(wheel), drawn(door), drawn(hood)]).toEqual([false, true, true, false])
		visibility.unisolate()
		expect([drawn(body), drawn(wheel), drawn(door), drawn(hood)]).toEqual([true, true, true, true])
	})

	it('keeps what was hidden during it hidden once it ends', () => {
		const { root, base } = assembly()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const [housingRow, boltRow] = model.topLevel()
		const [lidRow] = model.childrenOf(housingRow)

		visibility.isolate([lidRow, boltRow])
		visibility.setNodesHidden([base], true)
		visibility.unisolate()

		expect(base.visible).toBe(false)
	})
})

describe('an IFC model\'s element types', () => {
	/** Level 1 > [North wall, South wall (two meshes)], Level 2 > [Front door], and a Slab no storey holds */
	const building = () => {
		const ifcMesh = (expressID) => {
			const m = mesh(`IFC_${expressID}`)
			m.userData.ifc = { expressID, geometryExpressID: 1 }
			return m
		}
		const root = group('', ifcMesh(26), ifcMesh(30), ifcMesh(30), ifcMesh(41), ifcMesh(50))
		applyIfcStructure(root, {
			elements: new Map([
				[26, { expressID: 26, typeLabel: 'Wall', name: 'North wall', globalId: 'g26' }],
				[30, { expressID: 30, typeLabel: 'Wall', name: 'South wall', globalId: 'g30' }],
				[41, { expressID: 41, typeLabel: 'Door', name: 'Front door', globalId: 'g41' }],
				[50, { expressID: 50, typeLabel: 'Slab', name: '', globalId: '' }],
			]),
			containerOf: new Map([[26, 17], [30, 17], [41, 39]]),
			containers: new Map([
				[17, { expressID: 17, typeLabel: 'Building Storey', name: 'Level 1' }],
				[39, { expressID: 39, typeLabel: 'Building Storey', name: 'Level 2' }],
			]),
		})
		const byName = (name) => root.getObjectByName(name)
		return { root, byName }
	}

	it('lists each type once, alphabetically, with its elements, and no storey', () => {
		const { root, byName } = building()

		const types = ifcTypesOf(root)

		expect(types.map((type) => type.label)).toEqual(['Door', 'Slab', 'Wall'])
		// The wall drawn as two meshes is one element, its group
		expect(types[2].nodes).toEqual([byName('North wall'), byName('South wall')])
		expect(byName('South wall').isGroup).toBe(true)
		expect(types[0].nodes).toEqual([byName('Front door')])
	})

	it('lists nothing for a model that is not an IFC, or one whose elements were not named', () => {
		expect(ifcTypesOf(group('', mesh('Bracket')))).toEqual([])
		const unnamed = mesh('IFC_26')
		unnamed.userData.ifc = { expressID: 26 }
		expect(ifcTypesOf(group('', unnamed))).toEqual([])
	})

	it('hides and shows a type\'s elements as Hide does, and Show all brings them back', () => {
		const { root } = building()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const walls = ifcTypesOf(root).find((type) => type.label === 'Wall').nodes

		expect(visibility.setNodesHidden(walls, true)).toBe(true)
		expect(walls.map((node) => node.visible)).toEqual([false, false])
		expect(visibility.hiddenCount).toBe(2)
		expect(visibility.setNodesHidden(walls, true)).toBe(false)

		expect(visibility.setNodesHidden(walls, false)).toBe(true)
		expect(walls.map((node) => node.visible)).toEqual([true, true])

		visibility.setNodesHidden(walls, true)
		visibility.showAll()
		expect(walls.map((node) => node.visible)).toEqual([true, true])
		// Only a viewer tool hid them: a thumbnail shows them
		visibility.setNodesHidden(walls, true)
		expect(withViewerHiddenShown(root, () => walls.map((node) => node.visible))).toEqual([true, true])
	})

	it('leaves an element shown under a hidden storey covered, as a row\'s own Show does', () => {
		const { root, byName } = building()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const level1 = model.topLevel().find((row) => row.label === 'Level 1')
		const walls = ifcTypesOf(root).find((type) => type.label === 'Wall').nodes

		visibility.setHidden(level1, true)
		visibility.setNodesHidden(walls, true)
		visibility.setNodesHidden(walls, false)

		expect(byName('North wall').visible).toBe(true)
		expect(byName('Level 1').visible).toBe(false)
	})

	it('keeps a type hidden during an isolation hidden once the isolation ends', () => {
		const { root, byName } = building()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const typeNodes = (label) => ifcTypesOf(root).find((type) => type.label === label).nodes
		const level1 = model.topLevel().find((row) => row.label === 'Level 1')
		const northWall = model.childrenOf(level1).find((row) => row.label.startsWith('North wall'))

		// The isolation hides the slab and the south wall beside the north wall
		visibility.isolate(northWall)
		visibility.setNodesHidden(typeNodes('Slab'), true)
		visibility.setNodesHidden(typeNodes('Wall'), true)
		visibility.unisolate()

		expect(typeNodes('Slab').map((node) => node.visible)).toEqual([false])
		expect([byName('North wall').visible, byName('South wall').visible]).toEqual([false, false])
		expect(byName('Front door').visible).toBe(true)
	})

	it('shows a type during an isolation once the isolation ends, not beside the isolated row', () => {
		const { root, byName } = building()
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const typeNodes = (label) => ifcTypesOf(root).find((type) => type.label === label).nodes
		const level1 = model.topLevel().find((row) => row.label === 'Level 1')
		const northWall = model.childrenOf(level1).find((row) => row.label.startsWith('North wall'))

		visibility.setNodesHidden(typeNodes('Slab'), true)
		visibility.setNodesHidden([byName('South wall')], true)
		visibility.isolate(northWall)
		visibility.setNodesHidden(typeNodes('Slab'), false)
		visibility.setNodesHidden(typeNodes('Wall'), false)

		// Only the isolated wall is drawn while it is isolated
		expect(typeNodes('Slab').map((node) => node.visible)).toEqual([false])
		expect(byName('South wall').visible).toBe(false)
		expect(byName('North wall').visible).toBe(true)

		visibility.unisolate()
		expect(typeNodes('Slab').map((node) => node.visible)).toEqual([true])
		expect(byName('South wall').visible).toBe(true)
	})
})

describe('a Rhino model\'s layers', () => {
	/** As Rhino3dmLoader leaves it: a File3dm node with the layer table, and its objects */
	const rhino = () => {
		const object = (name, layerIndex) => {
			const m = mesh(name)
			m.userData = { objectType: 'Mesh', attributes: { layerIndex, name } }
			return m
		}
		const northWall = object('North wall', 0)
		const southWall = object('South wall', 0)
		const window = object('Window', 1)
		// An object with a mesh of its own under it is one object
		const inner = object('Inner', 1)
		window.add(inner)
		const chair = object('Chair', 3)
		// A block instance carries no layer: its objects carry their own
		const block = new THREE.Object3D()
		const blockGlass = object('Pane', 1)
		const blockChair = object('Stool', 3)
		block.add(blockGlass, blockChair)
		const stray = object('Stray', 9)
		const file = group('model.3dm', northWall, southWall, window, chair, block, stray)
		file.userData = {
			objectType: 'File3dm',
			layers: [
				{ name: 'Walls', fullPath: 'Walls', visible: true, index: 0 },
				{ name: 'Glass', fullPath: 'Glass', visible: true, index: 1 },
				{ name: 'Furniture', fullPath: 'Furniture', visible: true, index: 2 },
				{ name: 'Chairs', fullPath: 'Furniture::Chairs', visible: true, index: 3 },
			],
		}
		const root = group('', file)
		return { root, northWall, southWall, window, chair, blockGlass, blockChair }
	}

	it('lists each layer that has objects by its full path, sorted, with its objects', () => {
		const { root, northWall, southWall, window, chair, blockGlass, blockChair } = rhino()

		const layers = rhinoLayersOf(root)

		expect(layers.map((layer) => layer.label)).toEqual(['Furniture', 'Furniture › Chairs', 'Glass', 'Walls'])
		// Furniture has no objects of its own: it lists those of the layers beneath it
		expect(layers[0].nodes).toEqual([chair, blockChair])
		expect(layers[1].nodes).toEqual([chair, blockChair])
		expect(layers[2].nodes).toEqual([window, blockGlass])
		expect(layers[3].nodes).toEqual([northWall, southWall])
	})

	/**
	 * @param {Array<[string, string]>} objects - Each object's name and its layer's full path
	 * @return {{root: THREE.Object3D, byName: Function}} The model, and its objects by name
	 */
	const layered = (objects) => {
		const paths = [...new Set(objects.map(([, path]) => path))]
		const layers = paths.map((path, index) => ({ name: path.split('::').pop(), fullPath: path, visible: true, index }))
		const nodes = objects.map(([name, path]) => {
			const m = mesh(name)
			m.userData = { objectType: 'Mesh', attributes: { layerIndex: paths.indexOf(path), name } }
			return m
		})
		const file = group('model.3dm', ...nodes)
		file.userData = { objectType: 'File3dm', layers }
		return { root: group('', file), byName: (name) => nodes.find((node) => node.name === name) }
	}

	it('lists a parent\'s own objects and those of every layer beneath it, in the file\'s order', () => {
		const { root, byName } = layered([
			['Lamp', 'Furniture::Lamps::Desk'],
			['Sofa', 'Furniture'],
			['Chair', 'Furniture::Chairs'],
			['Desk lamp', 'Furniture::Lamps'],
		])

		const layers = rhinoLayersOf(root)

		expect(layers.map((layer) => [layer.label, layer.nodes.map((node) => node.name)])).toEqual([
			['Furniture', ['Lamp', 'Sofa', 'Chair', 'Desk lamp']],
			['Furniture › Chairs', ['Chair']],
			['Furniture › Lamps', ['Lamp', 'Desk lamp']],
			['Furniture › Lamps › Desk', ['Lamp']],
		])
		expect(layers[0].nodes[1]).toBe(byName('Sofa'))
	})

	it('puts a sub-layer right under its parent, whatever the names would sort as whole labels', () => {
		const { root } = layered([
			['A', 'Furniture A'],
			['B', 'Furniture::Chairs'],
			['C', 'Furniture'],
			// As a whole label, "Furniture - old" sorts before "Furniture › Chairs"
			['D', 'Furniture - old'],
		])

		expect(rhinoLayersOf(root).map((layer) => layer.label)).toEqual([
			'Furniture',
			'Furniture › Chairs',
			'Furniture - old',
			'Furniture A',
		])
	})

	it('hides every object beneath a parent with its switch, and Show all puts back what the file hid', () => {
		const { root, byName } = layered([
			['Chair', 'Furniture::Chairs'],
			['Table', 'Furniture::Tables'],
			['Wall', 'Walls'],
		])
		byName('Table').visible = false
		const visibility = createPartsVisibility(createPartsModel(root))
		const furniture = rhinoLayersOf(root).find((layer) => layer.label === 'Furniture').nodes

		expect(visibility.setNodesHidden(furniture, true)).toBe(true)
		expect(['Chair', 'Table', 'Wall'].map((name) => byName(name).visible)).toEqual([false, false, true])
		expect(visibility.setNodesHidden(furniture, false)).toBe(true)
		expect(['Chair', 'Table', 'Wall'].map((name) => byName(name).visible)).toEqual([true, true, true])
		visibility.showAll()
		expect(['Chair', 'Table', 'Wall'].map((name) => byName(name).visible)).toEqual([true, false, true])
	})

	it('finds the objects of a block with more objects than a call can take', () => {
		const block = new THREE.Object3D()
		for (let i = 0; i < 200000; i++) {
			const object = new THREE.Object3D()
			object.userData = { attributes: { layerIndex: 0 } }
			block.add(object)
		}
		const file = group('model.3dm', block)
		file.userData = { objectType: 'File3dm', layers: [{ name: 'Walls', fullPath: 'Walls', visible: true, index: 0 }] }
		expect(rhinoLayersOf(group('', file))[0].nodes).toHaveLength(200000)
	})

	it('lists none for a model the Rhino loader did not make', () => {
		expect(rhinoLayersOf(group('', mesh('Bracket')))).toEqual([])
		const bare = group('model.3dm', mesh('Cube'))
		bare.userData = { objectType: 'File3dm' }
		expect(rhinoLayersOf(group('', bare))).toEqual([])
	})

	it('hides and shows a layer as Hide does, and Show all puts back a layer the file hid', () => {
		const { root, northWall, southWall } = rhino()
		northWall.visible = false
		southWall.visible = false
		const visibility = createPartsVisibility(createPartsModel(root))
		const walls = rhinoLayersOf(root).find((layer) => layer.label === 'Walls').nodes

		expect(visibility.setNodesHidden(walls, false)).toBe(true)
		expect([northWall.visible, southWall.visible]).toEqual([true, true])
		visibility.showAll()
		expect([northWall.visible, southWall.visible]).toEqual([false, false])
	})
})
