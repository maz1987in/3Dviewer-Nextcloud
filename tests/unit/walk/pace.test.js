/**
 * How fast, how far ahead and how near Walk works, from the model's size.
 */
import { paceFor } from '../../../src/walk/pace.js'
import { isUsableCamera } from '../../../src/utils/viewLink.js'
import * as THREE from 'three'

test.each([
	['a room', 4, 1.5],
	['a house', 20, 2],
	['a street', 400, 6],
])('%s is walked at a pace in metres a second', (_, metres, speed) => {
	expect(paceFor(metres, 1000).speed).toBeCloseTo(speed)
	// The same place drawn in millimetres is walked the same
	expect(paceFor(metres * 1000, 1).speed).toBeCloseTo(speed * 1000)
})

test('a size no building has is walked as one 20 m long', () => {
	for (const [size, unit] of [[0.3, 1000], [90000, 1000], [6, 1]]) {
		const { speed, near } = paceFor(size, unit)
		expect(size / speed).toBeCloseTo(10)
		expect(near).toBeLessThan(size / 1000)
	}
})

test('walls one stands beside are drawn: 10 cm away in a house', () => {
	expect(paceFor(20, 1000).near).toBeLessThanOrEqual(0.1)
	expect(paceFor(400, 1000).near).toBeLessThanOrEqual(0.1)
})

test('a link copied while walking is taken: its target is not too close for the model', () => {
	const box = new THREE.Box3(new THREE.Vector3(-10, 0, -5), new THREE.Vector3(10, 6, 5))
	const { reach } = paceFor(20, 1000)
	expect(isUsableCamera([2, 1.6, 0], [2 + reach, 1.6, 0], box)).toBe(true)
	// And draws the whole model from there: a link draws to a hundred times that distance
	expect(reach * 100).toBeGreaterThan(20 * 2)
})
