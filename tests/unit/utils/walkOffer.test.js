/**
 * Where Walk is offered: in what one can stand in, and not on a part, a drawing or a toolpath.
 */
import * as THREE from 'three'
import { offersWalk } from '../../../src/utils/walkOffer.js'

const box = (x, y, z, userData = {}) => {
	const root = new THREE.Group()
	root.add(new THREE.Mesh(new THREE.BoxGeometry(x, y, z)))
	Object.assign(root.userData, userData)
	return root
}

test.each([
	['a house in metres', 1000, [12, 6, 9], true],
	['a small room in metres', 1000, [3.2, 2.4, 2.8], true],
	['a chair in metres', 1000, [0.6, 1.1, 0.6], false],
	['a house in millimetres', 1, [12000, 6000, 9000], true],
	['a printed part in millimetres', 1, [180, 60, 40], false],
])('%s', (_, millimetresPerUnit, size, offered) => {
	expect(offersWalk(box(...size), millimetresPerUnit)).toBe(offered)
})

test('a scan, a splat and an IFC model whatever their size, as their unit may be a guess', () => {
	expect(offersWalk(box(0.4, 0.4, 0.4, { tdvPointCloud: {} }), 1)).toBe(true)
	expect(offersWalk(box(0.4, 0.4, 0.4, { tdvSplat: {} }), 1)).toBe(true)
	const ifc = box(0.4, 0.4, 0.4)
	ifc.children[0].userData.ifc = { expressID: 1 }
	expect(offersWalk(ifc, 1000)).toBe(true)
})

test('not for a flat drawing or a toolpath, however large, nor without a model', () => {
	expect(offersWalk(box(20000, 9000, 0, { tdvDrawing: { flat: true } }), 1)).toBe(false)
	const toolpath = box(20000, 9000, 100)
	toolpath.name = 'GCodeToolpath'
	expect(offersWalk(toolpath, 1)).toBe(false)
	expect(offersWalk(null, 1)).toBe(false)
	expect(offersWalk(new THREE.Group(), 1000)).toBe(false)
})
