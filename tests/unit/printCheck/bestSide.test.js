/**
 * The side Print check lays a model on when asked for its best: the flat side with the least
 * overhang, by the rule the card's share uses, and of equal ones the one resting on most.
 */
import * as THREE from 'three'
import { bestSide } from '../../../src/printCheck/bestSide.js'
import { overhangAreas } from '../../../src/printCheck/surfaceMeasures.js'
import { bedAxes } from '../../../src/printCheck/buildVolume.js'

const AXES = (() => {
	const { up, width, depth } = bedAxes('y')
	return { up: up.toArray(), width: width.toArray(), depth: depth.toArray() }
})()
const REQUEST = { axes: AXES, thresholdDeg: 45, bedEpsilon: 0.01 }

/** A box from `min` to `max` as a surface part, its faces wound outward */
function box(min, max) {
	const geometry = new THREE.BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2])
	geometry.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2)
	return { positions: Float32Array.from(geometry.attributes.position.array), index: Uint32Array.from(geometry.index.array), surface: true }
}

/** A matrix turning about `axis` by `angle`, as 16 numbers */
const turned = (axis, angle) => new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(...axis).normalize(), angle).toArray()
const IDENTITY = new THREE.Matrix4().toArray()

// An L bracket: a 40 × 4 × 20 back, and a 4 × 30 × 20 wall on it
const BRACKET = [box([0, 0, 0], [40, 4, 20]), box([0, 0, 0], [4, 30, 20])]

/** The overhang `overhangAreas` measures once the model is laid with `down` pointing down */
function measuredLaid(parts, matrices, down) {
	const turn = new THREE.Matrix4().makeRotationFromQuaternion(
		new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...down).normalize(), new THREE.Vector3(0, -1, 0)))
	const laid = matrices.map((m) => turn.clone().multiply(new THREE.Matrix4().fromArray(m)).toArray())
	let bed = Infinity
	parts.forEach((part, i) => {
		const m = new THREE.Matrix4().fromArray(laid[i])
		for (let v = 0; v < part.positions.length; v += 3) {
			bed = Math.min(bed, new THREE.Vector3().fromArray(part.positions, v).applyMatrix4(m).y)
		}
	})
	return overhangAreas(parts, laid, [0, 1, 0], 45, bed, 0.01).overhangArea
}

const close = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-6)

test('a bracket on its side is laid on its long flat back', () => {
	// Turned a quarter about Z: the back stands up and the wall juts out over the bed
	const matrices = BRACKET.map(() => turned([0, 0, 1], -Math.PI / 2))
	const backDown = new THREE.Vector3(0, -1, 0).applyMatrix4(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 0, 1), -Math.PI / 2))

	const result = bestSide(BRACKET, { ...REQUEST, matrices })

	expect(result.better).toBe(true)
	expect(close(result.down, backDown.toArray())).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
	expect(result.current.overhangArea).toBeGreaterThan(0)
})

test('a cube lying on a face is already on its best side', () => {
	const cube = [box([0, 0, 0], [10, 10, 10])]

	const result = bestSide(cube, { ...REQUEST, matrices: [IDENTITY] })

	expect(result.better).toBe(false)
	expect(close(result.down, [0, -1, 0])).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
})

test('of sides with no overhang, the one resting on the most area wins: a plate is laid flat', () => {
	// A 40 × 2 × 40 plate stood on an edge: no overhang, but only 80 mm² on the bed
	const plate = [box([0, 0, 0], [40, 2, 40])]
	const matrices = [turned([1, 0, 0], Math.PI / 2)]

	const result = bestSide(plate, { ...REQUEST, matrices })

	expect(result.better).toBe(true)
	expect(Math.abs(result.down[1])).toBeLessThan(1e-6)
	expect(result.contactArea).toBeCloseTo(1600, 3)
	expect(result.current.contactArea).toBeCloseTo(80, 3)
})

test('the overhang told for the side chosen is what the card measures once laid so', () => {
	const matrices = BRACKET.map(() => turned([1, 1, 0], 2.1))

	const result = bestSide(BRACKET, { ...REQUEST, matrices })

	expect(result.overhangArea).toBeCloseTo(measuredLaid(BRACKET, matrices, result.down), 6)
	expect(result.current.overhangArea).toBeCloseTo(measuredLaid(BRACKET, matrices, [0, -1, 0]), 6)
	expect(result.overhangArea).toBeLessThanOrEqual(result.current.overhangArea)
	expect(result.totalArea).toBeGreaterThan(0)
})

test('each part is taken where its own matrix puts it', () => {
	// The wall as its own part, moved up so the bracket is whole only with its matrix
	const parts = [box([0, 0, 0], [40, 4, 20]), box([0, -10, 0], [4, 20, 20])]
	const lift = new THREE.Matrix4().makeTranslation(0, 10, 0)
	const turn = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(0, 0, 1), -Math.PI / 2)
	const matrices = [turn.toArray(), turn.clone().multiply(lift).toArray()]

	const result = bestSide(parts, { ...REQUEST, matrices })

	expect(close(result.down, new THREE.Vector3(0, -1, 0).applyMatrix4(turn).toArray())).toBe(true)
	expect(result.overhangArea).toBeCloseTo(0, 6)
})

test('a model with no surface has no side to choose', () => {
	const result = bestSide([{ positions: new Float32Array(9), index: null, surface: false }], { ...REQUEST, matrices: [IDENTITY] })

	expect(result.better).toBe(false)
	expect(result.totalArea).toBe(0)
})
