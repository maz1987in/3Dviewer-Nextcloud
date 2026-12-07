/**
 * An export of the parts chosen in Parts: the chosen nodes with all under them, the nodes
 * above them to place them, the own geometry of a mesh above them left out, and the rest
 * of the model left out, for the one call it is given only.
 */
import * as THREE from 'three'
import { planExport, exportScope } from '../../../src/utils/shownForExport.js'
import { setOwnGeometryOff } from '../../../src/utils/viewerHidden.js'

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
const names = (root) => {
	const out = []
	root.traverse((node) => out.push(node.name))
	return out
}
// What each node is while the call runs: a mesh, or a plain node standing in for one
const kinds = (root) => {
	const out = []
	root.traverse((node) => out.push(`${node.name}:${node.isMesh ? 'mesh' : 'node'}`))
	return out
}

/** Root > [Housing, Bolts > [Bolt A > [Shaft, Nut], Bolt B], Cover] */
function assembly() {
	const nut = mesh('Nut')
	const boltA = group('Bolt A', mesh('Shaft'), nut)
	const boltB = mesh('Bolt B')
	const bolts = group('Bolts', boltA, boltB)
	const root = group('Root', mesh('Housing'), bolts, mesh('Cover'))
	root.updateMatrixWorld(true)
	return { root, bolts, boltA, boltB, nut }
}

describe('only the parts chosen', () => {
	test('keeps a chosen part with all under it and the nodes above it, and leaves out the rest, for the call only', () => {
		const { root, boltA } = assembly()

		const seen = exportScope({ shown: false, chosen: [boltA] }).withShownOnly(root, () => names(root))

		expect(seen).toEqual(['Root', 'Bolts', 'Bolt A', 'Shaft', 'Nut'])
		expect(names(root)).toEqual(['Root', 'Housing', 'Bolts', 'Bolt A', 'Shaft', 'Nut', 'Bolt B', 'Cover'])
	})

	test('a mesh above a chosen part is written without its own geometry, and keeps its place', () => {
		const wheel = mesh('Wheel')
		const body = mesh('Body')
		body.position.set(1, 2, 3)
		body.add(wheel, mesh('Door'))
		const root = group('Root', body, mesh('Other'))
		root.updateMatrixWorld(true)

		const seen = exportScope({ shown: false, chosen: [wheel] }).withShownOnly(root, () => {
			expect(root.children[0].position.toArray()).toEqual([1, 2, 3])
			return kinds(root)
		})

		expect(seen).toEqual(['Root:node', 'Body:node', 'Wheel:mesh'])
		expect(root.children[0]).toBe(body)
		expect(body.children).toHaveLength(2)
	})

	test('a chosen part inside another chosen part adds nothing, and two apart are both kept', () => {
		const { root, bolts, boltA, boltB } = assembly()

		expect(exportScope({ shown: false, chosen: [bolts, boltA] }).withShownOnly(root, () => names(root)))
			.toEqual(['Root', 'Bolts', 'Bolt A', 'Shaft', 'Nut', 'Bolt B'])
		const housing = root.children[0]
		expect(exportScope({ shown: false, chosen: [housing, boltB] }).withShownOnly(root, () => names(root)))
			.toEqual(['Root', 'Housing', 'Bolts', 'Bolt B'])
	})

	test('with the parts showing too, a hidden part inside the choice is left out; without, it is kept', () => {
		const { root, boltA, nut } = assembly()
		nut.visible = false

		expect(exportScope({ shown: true, chosen: [boltA] }).withShownOnly(root, () => names(root)))
			.toEqual(['Root', 'Bolts', 'Bolt A', 'Shaft'])
		expect(exportScope({ shown: false, chosen: [boltA] }).withShownOnly(root, () => names(root)))
			.toEqual(['Root', 'Bolts', 'Bolt A', 'Shaft', 'Nut'])
	})

	test('with the parts showing too, a mesh drawn without its geometry stands in, chosen or not', () => {
		const wheel = mesh('Wheel')
		const body = mesh('Body')
		body.add(wheel)
		const root = group('Root', body)
		root.updateMatrixWorld(true)
		setOwnGeometryOff(body, true)

		expect(exportScope({ shown: true, chosen: [body] }).withShownOnly(root, () => kinds(root)))
			.toEqual(['Root:node', 'Body:node', 'Wheel:mesh'])
	})

	test('the plan lists the stand-ins and what is left out, and changes nothing', () => {
		const { root, bolts, boltA, boltB } = assembly()
		bolts.add(mesh('Washer'))
		const plan = planExport(root, { shown: false, chosen: [boltA] })

		expect(plan.leftOut.map((node) => node.name)).toEqual(['Housing', 'Bolt B', 'Washer', 'Cover'])
		expect(plan.standIns).toEqual([])
		expect(boltB.parent).toBe(bolts)
	})

	test('the scope copies only the chosen parts for GLB and USDZ, leaving the model whole', () => {
		const { root, boltB } = assembly()
		const cloneTree = (node) => node.clone()

		const copy = exportScope({ shown: false, chosen: [boltB] }).copyShown(root, cloneTree)

		expect(names(copy)).toEqual(['Root', 'Bolts', 'Bolt B'])
		expect(names(root)).toHaveLength(8)
	})

	test('a chosen skinned mesh keeps the bones it is bound to, and leaves out what hangs off them unchosen', () => {
		const hips = new THREE.Bone()
		hips.name = 'Hips'
		const spine = new THREE.Bone()
		spine.name = 'Spine'
		const hand = new THREE.Bone()
		hand.name = 'Hand'
		hips.add(spine)
		spine.add(hand)
		hand.add(mesh('Sword'))
		const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
		body.name = 'Body'
		const armature = group('Armature', hips, body, mesh('Clothes'))
		const root = group('Root', armature, mesh('Ground'))
		root.updateMatrixWorld(true)
		body.bind(new THREE.Skeleton([hips, spine, hand]))

		expect(exportScope({ shown: false, chosen: [body] }).withShownOnly(root, () => names(root)))
			.toEqual(['Root', 'Armature', 'Hips', 'Spine', 'Hand', 'Body'])
	})

	test('no choice is the parts showing, as before', () => {
		const { root, boltA } = assembly()
		boltA.visible = false

		expect(exportScope({ shown: true }).withShownOnly(root, () => names(root)))
			.toEqual(['Root', 'Housing', 'Bolts', 'Bolt B', 'Cover'])
		expect(planExport(root).leftOut).toEqual([boltA])
	})
})
