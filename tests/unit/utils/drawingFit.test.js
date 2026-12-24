import * as THREE from 'three'
import { drawingFit, isAtFit } from '../../../src/utils/drawingFit.js'

const box = new THREE.Box3(new THREE.Vector3(-100, -50, 0), new THREE.Vector3(100, 50, 0))
const centre = new THREE.Vector3(0, 0, 0)
const camera = (aspect) => new THREE.PerspectiveCamera(60, aspect)
/** How much of the drawing's plane a camera there sees across. */
const width = ({ distance }, aspect) => 2 * distance * Math.tan(Math.PI / 6) * aspect

describe('drawingFit', () => {
	it.each([0.5, 1, 3])('shows the whole width in a window of shape %d', (aspect) => {
		const fit = drawingFit(box, centre, camera(aspect), 800)

		expect(width(fit, aspect)).toBeGreaterThan(200)
		expect(fit.position.toArray()).toEqual([0, 0, fit.distance])
	})

	it.each([300, 388, 800])('keeps the top of the drawing out from under the top bar on a canvas %d high', (height) => {
		const { distance } = drawingFit(box, centre, camera(3), height)
		const pixels = 100 / (2 * distance * Math.tan(Math.PI / 6)) * height

		expect((height - pixels) / 2).toBeGreaterThan(56)
		expect(pixels).toBeGreaterThan(height / 2 - 1)
	})

	it('stands further back in a tall window than in a wide one', () => {
		expect(drawingFit(box, centre, camera(0.5), 800).distance).toBeCloseTo(drawingFit(box, centre, camera(1), 800).distance * 2, 6)
		expect(drawingFit(box, centre, camera(0.5), 800).zoom).toBeCloseTo(drawingFit(box, centre, camera(1), 800).zoom / 2, 6)
	})
})

describe('isAtFit', () => {
	const fit = drawingFit(box, centre, camera(1), 800)
	const placed = (made = camera(1)) => {
		made.position.copy(fit.position)
		return made
	}

	it('is so until the camera or its target is moved', () => {
		expect(isAtFit(placed(), centre, fit)).toBe(true)
		expect(isAtFit(placed(), new THREE.Vector3(5, 0, 0), fit)).toBe(false)
		const moved = placed()
		moved.position.x += 5
		expect(isAtFit(moved, centre, fit)).toBe(false)
	})

	it('is not once an orthographic camera is zoomed, which does not move it', () => {
		const flat = placed(new THREE.OrthographicCamera())
		flat.zoom = fit.zoom
		expect(isAtFit(flat, centre, fit)).toBe(true)
		flat.zoom *= 1.5
		expect(isAtFit(flat, centre, fit)).toBe(false)
	})
})
