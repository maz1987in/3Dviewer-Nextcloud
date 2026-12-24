import * as THREE from 'three'
import { framePair, rememberClipping } from '../../../src/compare/pairCamera.js'

const boxOf = (min, max) => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max))

/** Whether every corner of a box is on the screen and inside the clipping range. */
function inView(camera, box) {
	camera.updateMatrixWorld()
	return [0, 1, 2, 3, 4, 5, 6, 7].every((i) => {
		const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
		return corner.project(camera).toArray().every((value) => value >= -1 && value <= 1)
	})
}

const cameras = {
	// As set for a part of 60 mm
	'with perspective': () => new THREE.PerspectiveCamera(60, 1.6, 0.74, 7392),
	'without perspective': () => new THREE.OrthographicCamera(-8, 8, 5, -5, 0.1, 1000),
}

describe.each(Object.entries(cameras))('%s', (_, make) => {
	test.each([
		['two parts', boxOf([-75, 0, -20], [75, 20, 20])],
		['a part and a building', boxOf([-9030, 0, -4000], [15000, 3000, 4000])],
	])('%s are in view', (__, box) => {
		const camera = make()
		const { center, distance } = framePair(camera, box)
		camera.lookAt(center)

		expect(inView(camera, box)).toBe(true)
		expect(camera.position.distanceTo(center)).toBeCloseTo(distance, 6)
	})

	test('two models of no size leave the projection as it was', () => {
		const camera = make()
		const { near, far, zoom } = camera
		framePair(camera, boxOf([1, 2, 3], [1, 2, 3]))
		expect([camera.near, camera.far, camera.zoom]).toEqual([near, far, zoom])
	})

	test('the clipping range only grows, and goes back', () => {
		const camera = make()
		const { near, far } = camera
		const putBack = rememberClipping([camera, null])

		framePair(camera, boxOf([-9030, 0, -4000], [15000, 3000, 4000]))
		expect(camera.near).toBe(near)
		expect(camera.far).toBeGreaterThan(far)

		putBack()
		expect([camera.near, camera.far]).toEqual([near, far])
	})
})
