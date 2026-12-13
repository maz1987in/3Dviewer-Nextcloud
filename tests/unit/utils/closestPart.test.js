const THREE = require('three')
const { closestPart } = require('../../../src/utils/closestPart.js')

const box = (x, scale = 1) => {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
	mesh.position.x = x
	mesh.scale.setScalar(scale)
	mesh.updateMatrixWorld(true)
	return { mesh, placement: mesh.matrixWorld.clone() }
}

describe('closestPart', () => {
	test('is the part whose surface the point is on', () => {
		const left = box(0)
		const right = box(0.9)
		// On the right box's far face; inside the left box's box, but not on its surface
		expect(closestPart(new THREE.Vector3(1.4, 0, 0), [left, right], 1e-3)).toBe(right)
		expect(closestPart(new THREE.Vector3(-0.5, 0.2, 0.1), [left, right], 1e-3)).toBe(left)
	})

	test('is nothing for a point on no part', () => {
		expect(closestPart(new THREE.Vector3(5, 0, 0), [box(0)], 1e-3)).toBeNull()
		expect(closestPart(new THREE.Vector3(0, 0, 0), [box(0)], 1e-3)).toBeNull()
	})

	test('measures in the world for a scaled part, at the placement given', () => {
		const big = box(10, 4)
		expect(closestPart(new THREE.Vector3(12, 0, 0), [big], 1e-3)).toBe(big)

		// The same part, placed elsewhere: as it would be with the parts together
		const elsewhere = { mesh: big.mesh, placement: new THREE.Matrix4().makeScale(4, 4, 4) }
		expect(closestPart(new THREE.Vector3(2, 0, 0), [elsewhere], 1e-3)).toBe(elsewhere)
	})
})

test('two parts sharing a face: the first given is the one', () => {
	const left = box(0)
	const right = box(1)
	expect(closestPart(new THREE.Vector3(0.5, 0, 0), [left, right], 1e-3)).toBe(left)
})
