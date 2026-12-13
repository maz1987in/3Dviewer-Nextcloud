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
})
