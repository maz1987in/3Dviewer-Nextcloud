import * as THREE from 'three'
import { createSnapMarker } from '../../../src/utils/snapMarker.js'
import { isHelperMesh } from '../../../src/utils/modelScaleUtils.js'

const size = () => 2

test('one marker at a time, moved while it means the same, and none of it left behind', () => {
	const group = new THREE.Group()
	const marker = createSnapMarker(() => group)
	marker.show({ point: new THREE.Vector3(1, 2, 3), kind: 'corner' }, size)
	const [corner] = group.children
	expect(corner.position.toArray()).toEqual([1, 2, 3])
	// No part of the model: not picked, and not counted in its size
	corner.traverse((object) => expect(isHelperMesh(object)).toBe(true))

	marker.show({ point: new THREE.Vector3(4, 5, 6), kind: 'corner' }, size)
	expect(group.children).toEqual([corner])
	expect(corner.position.toArray()).toEqual([4, 5, 6])

	const freed = jest.fn()
	corner.traverse(({ geometry, material }) => [geometry, material].forEach((held) => held.addEventListener('dispose', freed)))
	marker.show({ point: new THREE.Vector3(4, 5, 6), kind: 'edge' }, size)
	expect(group.children).toHaveLength(1)
	expect(group.children[0]).not.toBe(corner)
	expect(freed).toHaveBeenCalledTimes(4)

	marker.hide()
	expect(group.children).toHaveLength(0)
})

test('is drawn again after the group was emptied', () => {
	const group = new THREE.Group()
	const marker = createSnapMarker(() => group)
	marker.show({ point: new THREE.Vector3(), kind: 'centre' }, size)
	group.clear()
	marker.show({ point: new THREE.Vector3(), kind: 'centre' }, size)
	expect(group.children).toHaveLength(1)
})
