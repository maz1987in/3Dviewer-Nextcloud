const THREE = require('three')
const { createRootFollower } = require('../../../src/utils/rootFollower.js')

describe('createRootFollower', () => {
	test('has no change for a root it has not seen, then the change since it last looked', () => {
		const root = new THREE.Group()
		const follower = createRootFollower(() => root)
		expect(follower.change()).toBeNull()

		root.position.set(5, 0, 0)
		const change = follower.change()

		expect(new THREE.Vector3(1, 2, 3).applyMatrix4(change)).toEqual(new THREE.Vector3(6, 2, 3))
		expect(follower.change()).toBeNull()
	})

	test('takes a new model as it is, without a change', () => {
		const state = { root: new THREE.Group() }
		const follower = createRootFollower(() => state.root)
		follower.change()

		state.root = new THREE.Group()
		state.root.position.set(9, 9, 9)

		expect(follower.change()).toBeNull()
	})

	test('has no change without a root, or from a root it could not undo', () => {
		const state = { root: null }
		const follower = createRootFollower(() => state.root)
		expect(follower.change()).toBeNull()

		state.root = new THREE.Group()
		state.root.scale.set(0, 1, 1)
		follower.change()
		state.root.scale.set(1, 1, 1)

		expect(follower.change()).toBeNull()
		state.root.position.set(1, 0, 0)
		expect(follower.change()).not.toBeNull()
	})

	test('keeps the last placement it can undo while the root is scaled through zero', () => {
		const root = new THREE.Group()
		const follower = createRootFollower(() => root)
		follower.change()

		root.scale.set(0, 0, 0)
		expect(follower.change()).toBeNull()
		root.scale.set(2, 2, 2)

		expect(new THREE.Vector3(1, 0, 0).applyMatrix4(follower.change())).toEqual(new THREE.Vector3(2, 0, 0))
	})

	test('follows the root within the space the markers are in, not the world', () => {
		const scene = new THREE.Scene()
		const markers = new THREE.Group()
		const root = new THREE.Group()
		scene.add(markers, root)
		const follower = createRootFollower(() => root, () => markers)
		follower.change()

		// View in AR scales and moves the whole scene: markers and model go together
		scene.scale.set(0.001, 0.001, 0.001)
		scene.position.set(0, 0, -2)
		expect(follower.change()).toBeNull()

		root.position.set(3, 0, 0)
		expect(new THREE.Vector3().applyMatrix4(follower.change())).toEqual(new THREE.Vector3(3, 0, 0))
	})

	test('a move and its undo leave a point where it was', () => {
		const root = new THREE.Group()
		const follower = createRootFollower(() => root)
		follower.change()
		const point = new THREE.Vector3(1, 2, 3)

		root.rotation.set(0.3, 1.1, -0.4)
		root.position.set(4, -5, 6)
		root.scale.set(1.5, 1.5, 1.5)
		point.applyMatrix4(follower.change())
		// Reset puts the model back
		root.rotation.set(0, 0, 0)
		root.position.set(0, 0, 0)
		root.scale.set(1, 1, 1)
		point.applyMatrix4(follower.change())

		expect(point.x).toBeCloseTo(1)
		expect(point.y).toBeCloseTo(2)
		expect(point.z).toBeCloseTo(3)
	})
})
