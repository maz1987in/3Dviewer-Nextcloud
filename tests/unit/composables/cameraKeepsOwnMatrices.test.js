/**
 * The camera's render brings every object's matrices up to date first. One that sets its own
 * (`matrixAutoUpdate` off: Changes' and Print check's colours, which follow the model) keeps
 * it: worked out again from its position it would be at the scene's origin, drawn there or
 * culled as if it were.
 */
import * as THREE from 'three'
import { useCamera } from '../../../src/composables/useCamera.js'

test('what sets its own matrix is rendered where it put itself, and the rest where its position says', () => {
	const camera = useCamera()
	camera.initCamera(100, 100, false)
	const scene = new THREE.Scene()
	const follower = new THREE.Group()
	follower.matrixAutoUpdate = false
	follower.matrix.makeTranslation(-125, 0, 30)
	const child = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
	child.position.set(1, 2, 3)
	follower.add(child)
	const moved = new THREE.Group()
	moved.position.set(4, 5, 6)
	scene.add(follower, moved)
	const renderer = { render: jest.fn() }

	camera.render(renderer, scene)

	expect(renderer.render).toHaveBeenCalled()
	const at = (object) => new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).toArray()
	expect(at(follower)).toEqual([-125, 0, 30])
	expect(at(child)).toEqual([-124, 2, 33])
	expect(at(moved)).toEqual([4, 5, 6])
})
