/**
 * How big a model is shown in VR and where it stands, and the person who walks round it:
 * their eyes, given by the headset in metres, carried to the scene's own place and units.
 */
import * as THREE from 'three'
import { createPerson, placeModel } from '../../../src/xr/vrPlace.js'

/** A box of this size standing on y = 0, its middle at x and z. */
function standing(width, height, depth, x = 0, z = 0) {
  return new THREE.Box3(
	new THREE.Vector3(x - width / 2, 0, z - depth / 2),
	new THREE.Vector3(x + width / 2, height, z + depth / 2),
)
}

/** A head at a point, turned about the upright and then up or down. */
function headAt(x, y, z, yaw = 0, pitch = 0) {
  return new THREE.Matrix4().compose(
	new THREE.Vector3(x, y, z),
	new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')),
	new THREE.Vector3(1, 1, 1),
)
}

/** An eye as three.js has it from the headset: its pose and projection, in metres. */
function eyeAt(head) {
	const eye = new THREE.PerspectiveCamera(90, 1, 0.05, 100)
	eye.matrix.copy(head)
	return eye
}

/** Where a point of the scene is from an eye the person's pose was carried for, in metres. */
function seenFrom(person, place, head, point) {
	const eye = eyeAt(head)
	person.carry(eye)
	return point.clone().applyMatrix4(eye.matrix.clone().invert()).divideScalar(place.unitsPerMetre)
}

/** The box as someone at `head` sees it, in metres from their eyes. */
function boxSeen(person, place, head, box) {
	const eye = eyeAt(head)
	person.carry(eye)
	return box.clone().applyMatrix4(eye.matrix.clone().invert().premultiply(new THREE.Matrix4().makeScale(1 / place.unitsPerMetre, 1 / place.unitsPerMetre, 1 / place.unitsPerMetre)))
}

/** The same, for a head that faces straight on, in metres from the floor below it. */
const onTheFloor = (box, eyeHeight) => box.clone().translate(new THREE.Vector3(0, eyeHeight, 0))

describe('placeModel: how big a model is shown', () => {
	it.each([
		['a 100 mm part, in millimetres', 100, 0.001, 0.1, null],
		['a 2 m chair, in metres', 2, 1, 2, null],
		['the smallest shown at real size', 50, 0.001, 0.05, null],
		['the largest shown at real size', 30, 1, 30, null],
		['a 4 mm bead', 4, 0.001, 0.4, '100:1'],
		['a 45 mm ring, in metres', 0.045, 1, 0.45, '10:1'],
		['a 40 m house', 40, 1, 2, '1:20'],
		['a 41 m house', 41, 1, 0.82, '1:50'],
		['a 9 km valley', 9000, 1, 1.8, '1:5000'],
	])('%s', (name, units, metresPerUnit, shown, scale) => {
		const place = placeModel(standing(units, units / 2, units / 4), metresPerUnit)

		expect(units / place.unitsPerMetre).toBeCloseTo(shown, 9)
		expect(place.scale).toBe(scale)
	})

	it('has something to stand by when the model has no size, or nothing to measure', () => {
		const point = new THREE.Box3(new THREE.Vector3(1, 2, 3), new THREE.Vector3(1, 2, 3))
		for (const box of [point, new THREE.Box3()]) {
			const place = placeModel(box, 0.001)
			expect(place.unitsPerMetre).toBeCloseTo(1000, 9)
			expect(place.scale).toBe(null)
			expect([...place.anchor.toArray(), ...place.spot.toArray()].every(Number.isFinite)).toBe(true)
		}
	})
})

describe('createPerson: where the model is to them', () => {
	it('puts a part in millimetres at table height within reach, at its real size', () => {
		// As the viewer leaves a model it has placed: away from the origin
		const box = standing(100, 60, 40, 30, -20)
		const place = placeModel(box, 0.001)
		const person = createPerson(place)
		const head = headAt(0, 1.6, 0)
		person.seat(head)

		const seen = onTheFloor(boxSeen(person, place, head, box), 1.6)
		expect(seen.min.toArray()).toEqual([-0.05, 0.9, -0.72].map((v) => expect.closeTo(v, 9)))
		expect(seen.max.toArray()).toEqual([0.05, 0.96, -0.68].map((v) => expect.closeTo(v, 9)))
	})

	it('stands a chair in metres on the floor, a step and a half in front of the person', () => {
		const box = standing(0.6, 1, 0.6)
		const place = placeModel(box, 1)
		const person = createPerson(place)
		const head = headAt(0, 1.6, 0)
		person.seat(head)

		const seen = onTheFloor(boxSeen(person, place, head, box), 1.6)
		expect(seen.min.y).toBeCloseTo(0, 9)
		expect(seen.max.z).toBeCloseTo(-1.5, 9)
	})

	it('stands further from a house, so all of it is in view', () => {
		const box = standing(20, 8, 10)
		const place = placeModel(box, 1)
		const person = createPerson(place)
		const head = headAt(0, 1.6, 0)
		person.seat(head)

		expect(boxSeen(person, place, head, box).max.z).toBeCloseTo(-15, 9)
	})

	it.each([
		['level', 0],
		['down at the keyboard', -1.2],
		['straight down', -Math.PI / 2],
		['straight up', Math.PI / 2],
	])('is in front of the person wherever in the room they start and whichever way they face, looking %s', (name, pitch) => {
		const box = standing(100, 100, 100)
		const place = placeModel(box, 0.001)
		const person = createPerson(place)
		person.seat(headAt(2, 1.7, -3, 2.1, pitch))

		const level = headAt(2, 1.7, -3, 2.1)
		const middle = seenFrom(person, place, level, box.getCenter(new THREE.Vector3()))
		expect(middle.x).toBeCloseTo(0, 6)
		expect(middle.y).toBeCloseTo(0.95 - 1.7, 6)
		expect(middle.z).toBeCloseTo(-0.7, 6)
		// Its front, +Z, is towards them
		expect(seenFrom(person, place, level, new THREE.Vector3(0, 50, 50)).z).toBeCloseTo(-0.65, 6)
	})

	it('draws the headset\'s own clipping range, and a point where the headset would, for distances in units', () => {
		const place = placeModel(standing(100, 100, 100), 0.001)
		const person = createPerson(place)
		const head = headAt(0, 1.6, 0)
		person.seat(head)
		const eye = eyeAt(head)
		const metres = eye.projectionMatrix.clone()
		person.carry(eye)

		for (const z of [-0.05, -0.7, -100]) {
			const inMetres = new THREE.Vector3(0.01, 0.02, z)
			const inUnits = inMetres.clone().multiplyScalar(1000)
			const drawn = inUnits.applyMatrix4(eye.projectionMatrix)
			const wanted = inMetres.applyMatrix4(metres)
			expect(drawn.distanceTo(wanted)).toBeLessThan(1e-6)
		}
		const both = eye.projectionMatrix.clone().multiply(eye.projectionMatrixInverse)
		both.elements.forEach((value, at) => expect(value).toBeCloseTo(at % 5 === 0 ? 1 : 0, 6))
	})
})

describe('createPerson: walking and turning', () => {
	const box = standing(0.6, 1, 0.6)
	const middle = new THREE.Vector3(0, 0, 0)

	it('walks the way the head faces, along the floor even when looking down', () => {
		const place = placeModel(box, 1)
		const person = createPerson(place)
		// Facing the model, which is towards -x of the headset's own space
		const head = headAt(0, 1.6, 0, Math.PI / 2, -0.5)
		person.seat(head)
		const level = headAt(0, 1.6, 0, Math.PI / 2)
		const before = seenFrom(person, place, level, middle)

		person.walk({ forward: 0.5, right: 0.2 }, head)

		const after = seenFrom(person, place, level, middle)
		expect(after.z - before.z).toBeCloseTo(0.5, 9)
		expect(after.x - before.x).toBeCloseTo(-0.2, 9)
		expect(after.y).toBeCloseTo(before.y, 9)
	})

	it('turns where they stand, not about the middle of the room', () => {
		const place = placeModel(box, 1)
		const person = createPerson(place)
		person.seat(headAt(0, 1.6, 0))
		// They have since walked a step in their real room
		const head = headAt(1, 1.6, 0.5)
		const distance = seenFrom(person, place, head, middle).length()
		const eye = eyeAt(head)
		person.carry(eye)
		const stood = new THREE.Vector3().setFromMatrixPosition(eye.matrix)

		// To the right: what was ahead is now to the left
		const ahead = seenFrom(person, place, head, stood.clone().add(new THREE.Vector3(0, 0, -1)))
		expect(ahead.x).toBeCloseTo(0, 9)
		person.turn(-Math.PI / 6, head)

		expect(seenFrom(person, place, head, stood.clone().add(new THREE.Vector3(0, 0, -1))).x).toBeCloseTo(-0.5, 9)
		expect(seenFrom(person, place, head, middle).length()).toBeCloseTo(distance, 9)
		const turned = eyeAt(head)
		person.carry(turned)
		expect(new THREE.Vector3().setFromMatrixPosition(turned.matrix).distanceTo(stood)).toBeLessThan(1e-9)
	})
})
