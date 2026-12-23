import * as THREE from 'three'
import { noteAt } from '../../../src/utils/markerPick.js'
import { worldPerPixel } from '../../../src/utils/markerScale.js'

const canvas = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 600 }) }
const click = (x, y, pointerType = 'mouse') => ({ target: canvas, clientX: 100 + x, clientY: 50 + y, pointerType })

const perspective = () => {
	const camera = new THREE.PerspectiveCamera(60, 800 / 600, 0.1, 1000)
	camera.position.set(0, 0, 10)
	camera.updateMatrixWorld()
	return camera
}
const note = (x, y, z, { radius = 0.01, visible = true } = {}) => {
	const pointMesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 4, 4))
	pointMesh.position.set(x, y, z)
	pointMesh.visible = visible
	return { point: pointMesh.position, pointMesh }
}

describe('worldPerPixel', () => {
	test('is the height the camera sees at the point, over the canvas\'s', () => {
		const camera = perspective()
		const seen = 2 * 10 * Math.tan(Math.PI / 6)
		expect(worldPerPixel(camera, new THREE.Vector3(0, 0, 0), 600)).toBeCloseTo(seen / 600)
		// The same at the side of the picture, and half as much half as far away
		expect(worldPerPixel(camera, new THREE.Vector3(4, 0, 0), 600)).toBeCloseTo(seen / 600)
		expect(worldPerPixel(camera, new THREE.Vector3(0, 0, 5), 600)).toBeCloseTo(seen / 1200)
	})

	test('is the same at every depth without perspective, and follows the zoom', () => {
		const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 100)
		camera.zoom = 2
		expect(worldPerPixel(camera, new THREE.Vector3(0, 0, -7), 600)).toBeCloseTo(6 / 2 / 600)
	})
})

describe('noteAt', () => {
	test('finds the marker clicked, or nearly', () => {
		const middle = note(0, 0, 0)
		const notes = [note(3, 0, 0), middle]
		expect(noteAt(notes, click(400, 300), perspective())).toBe(middle)
		expect(noteAt(notes, click(406, 304), perspective())).toBe(middle)
		expect(noteAt(notes, click(400, 312), perspective())).toBeNull()
		expect(noteAt(notes, click(400, 312, 'touch'), perspective())).toBe(middle)
	})

	test('takes the nearest of two, and all of one drawn larger', () => {
		const camera = perspective()
		const left = note(0, 0, 0)
		const right = note(0.1, 0, 0)
		expect(noteAt([left, right], click(404, 300), camera)).toBe(right)
		const big = note(0, 0, 0, { radius: 1 })
		expect(noteAt([big], click(430, 300), camera)).toBe(big)
		big.pointMesh.scale.setScalar(0.1)
		expect(noteAt([big], click(430, 300), camera)).toBeNull()
	})

	test('leaves out markers that are hidden, not drawn, or behind the camera', () => {
		const notes = [note(0, 0, 0, { visible: false }), { pointMesh: null }, note(0, 0, 20)]
		expect(noteAt(notes, click(400, 300), perspective())).toBeNull()
	})
})
