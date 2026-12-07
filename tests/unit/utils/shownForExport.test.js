/**
 * What an export of the parts showing leaves out, and that it leaves them out only for
 * the one synchronous call it is given: hidden nodes, and the own geometry of a mesh the
 * viewer draws without it while a part inside it is isolated.
 */
import * as THREE from 'three'
import { planShownOnly, withPlan, withShownOnly } from '../../../src/utils/shownForExport.js'
import { offersChosenOnly, offersEachFile, offersShownOnly } from '../../../src/utils/shownOnlyOffer.js'
import { isOwnGeometryOff, setOwnGeometryOff } from '../../../src/utils/viewerHidden.js'
import { createPartsModel, createPartsVisibility } from '../../../src/utils/partsTree.js'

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

describe('withShownOnly', () => {
	it('leaves out a hidden node and all under it for the call, then puts it back where it was', () => {
		const nut = mesh('Nut')
		const bolt = group('Bolt', mesh('Shaft'), nut)
		const root = group('Root', mesh('Housing'), bolt, mesh('Cover'))
		bolt.visible = false
		nut.visible = false

		expect(planShownOnly(root).leftOut).toEqual([bolt])
		const seen = withShownOnly(root, () => names(root))

		expect(seen).toEqual(['Root', 'Housing', 'Cover'])
		expect(root.children.map((child) => child.name)).toEqual(['Housing', 'Bolt', 'Cover'])
		expect(bolt.parent).toBe(root)
		expect(bolt.visible).toBe(false)
	})

	it('stands in for a mesh drawn without its own geometry, keeping its place, transform and children', () => {
		const wheel = mesh('Wheel')
		const body = mesh('Body')
		body.position.set(1, 2, 3)
		body.add(wheel)
		const root = group('Root', body, mesh('Other'))
		root.updateMatrixWorld(true)
		setOwnGeometryOff(body, true)

		withShownOnly(root, () => {
			const standIn = root.children[0]
			expect(standIn).not.toBe(body)
			expect(standIn.isMesh).toBeFalsy()
			expect(standIn.name).toBe('Body')
			expect(standIn.position.toArray()).toEqual([1, 2, 3])
			expect(standIn.matrixWorld.equals(body.matrixWorld)).toBe(true)
			expect(standIn.children).toEqual([wheel])
			expect(wheel.parent).toBe(standIn)
			const meshes = []
			root.traverse((node) => node.isMesh && meshes.push(node.name))
			expect(meshes).toEqual(['Wheel', 'Other'])
		})

		expect(root.children[0]).toBe(body)
		expect(body.children).toEqual([wheel])
		expect(wheel.parent).toBe(body)
	})

	it('gives the stand-in the mesh\'s pivot and userData, so a writer that recomputes matrices puts its children where they were', () => {
		const wheel = mesh('Wheel')
		wheel.position.set(2, 0, 0)
		const body = mesh('Body')
		body.pivot = new THREE.Vector3(1, 0, 0)
		body.rotation.z = Math.PI / 2
		body.userData = { partNumber: 'B-1' }
		body.add(wheel)
		const root = group('Root', body)
		root.updateMatrixWorld(true)
		const before = new THREE.Vector3().setFromMatrixPosition(wheel.matrixWorld)
		setOwnGeometryOff(body, true)

		withShownOnly(root, () => {
			const standIn = root.children[0]
			// As the 3MF writer and GLTFExporter do: matrices from position, rotation, scale and pivot
			root.updateMatrixWorld(true)
			const after = new THREE.Vector3().setFromMatrixPosition(wheel.matrixWorld)
			expect(after.distanceTo(before)).toBeLessThan(1e-9)
			expect(standIn.pivot).not.toBe(body.pivot)
			expect(standIn.pivot.toArray()).toEqual([1, 0, 0])
			expect(standIn.userData).toBe(body.userData)
		})
	})

	it('puts everything back when the call throws', () => {
		const hidden = mesh('Hidden')
		hidden.visible = false
		const body = mesh('Body')
		body.add(mesh('Wheel'))
		const root = group('Root', hidden, body)
		setOwnGeometryOff(body, true)

		expect(() => withShownOnly(root, () => { throw new Error('exporter failed') })).toThrow('exporter failed')

		expect(root.children).toEqual([hidden, body])
		expect(body.children[0].parent).toBe(body)
	})

	it('runs the call as it is with no plan, and changes nothing while planning', () => {
		const hidden = mesh('Hidden')
		hidden.visible = false
		const root = group('Root', hidden)

		const plan = planShownOnly(root)

		expect(root.children).toEqual([hidden])
		expect(withPlan(null, () => names(root))).toEqual(['Root', 'Hidden'])
		expect(withPlan(plan, () => names(root))).toEqual(['Root'])
	})
})

describe('the Parts panel and meshes drawn without their geometry', () => {
	it('records the mesh above an isolated part, and forgets it when the isolation ends', () => {
		const wheel = mesh('Wheel')
		const body = mesh('Body')
		body.add(wheel, mesh('Door'))
		const root = group('', body)
		const model = createPartsModel(root)
		const visibility = createPartsVisibility(model)
		const wheelRow = model.topLevel().find((row) => row.label === 'Wheel')

		visibility.isolate(wheelRow)
		expect(isOwnGeometryOff(body)).toBe(true)
		// An export of everything draws it again, and so does not leave it out
		const token = visibility.suspend()
		expect(isOwnGeometryOff(body)).toBe(false)
		visibility.resume(token)
		expect(isOwnGeometryOff(body)).toBe(true)

		visibility.unisolate()
		expect(isOwnGeometryOff(body)).toBe(false)
	})
})

describe('offersShownOnly', () => {
	it('offers the parts showing while the Parts panel hides or isolates something', () => {
		expect(offersShownOnly({ hidden: 2, isolated: false }, 'stl')).toBe(true)
		expect(offersShownOnly({ hidden: 0, isolated: true }, 'glb')).toBe(true)
	})

	it('does not while nothing is hidden, before the panel is loaded, or for a ZIP of the source files', () => {
		expect(offersShownOnly({ hidden: 0, isolated: false }, 'stl')).toBe(false)
		expect(offersShownOnly(null, 'stl')).toBe(false)
		expect(offersShownOnly(undefined, 'stl')).toBe(false)
		expect(offersShownOnly({ hidden: 3, isolated: true }, 'zip')).toBe(false)
	})
})

describe('offersChosenOnly', () => {
	it('offers the parts chosen while one or more are, for any format but a ZIP', () => {
		expect(offersChosenOnly({ count: 2 }, 'stl')).toBe(true)
		expect(offersChosenOnly({ count: 1 }, 'glb')).toBe(true)
		expect(offersChosenOnly({ count: 0 }, 'stl')).toBe(false)
		expect(offersChosenOnly({ count: 3 }, 'zip')).toBe(false)
		expect(offersChosenOnly(undefined, 'stl')).toBe(false)
	})
})

describe('offersEachFile', () => {
	it('offers a file per part while only the parts chosen are written and two or more are chosen, but not as a ZIP', () => {
		expect(offersEachFile({ count: 2 }, 'stl', true)).toBe(true)
		expect(offersEachFile({ count: 5 }, 'glb', true)).toBe(true)
		expect(offersEachFile({ count: 1 }, 'stl', true)).toBe(false)
		expect(offersEachFile({ count: 2 }, 'stl', false)).toBe(false)
		expect(offersEachFile({ count: 2 }, 'zip', true)).toBe(false)
		expect(offersEachFile(undefined, 'stl', true)).toBe(false)
	})
})
