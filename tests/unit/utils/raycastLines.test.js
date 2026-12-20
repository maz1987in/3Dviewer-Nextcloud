/**
 * Picking on a drawing: a click lands on the end of a line when one is near, otherwise on
 * the line, so that what is measured is what was drawn.
 */
import * as THREE from 'three'
import { isDrawingLine, raycastIntersection } from '../../../src/utils/modelScaleUtils.js'

/** A click on a 100 × 100 canvas, this many pixels right of and above its middle. */
const clickAt = (right, up = 0) => ({ clientX: 50 + right, clientY: 50 - up, target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } })

const HEIGHT = 2 * 10 * Math.tan(Math.PI / 8)
/** A pixel, in world units, where the drawing is. */
const PX = HEIGHT / 100

function camera(scale = 1) {
	const cam = new THREE.PerspectiveCamera(45, 1, 0.1 * scale, 100 * scale)
	cam.position.set(0, 0, 10 * scale)
	cam.updateMatrixWorld(true)
	return cam
}
function lines(...coords) {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(coords.flat(), 3))
	const object = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial())
	object.userData.tdvDrawn = 'POLYLINE'
	return object
}
function pick(click, cam, ...objects) {
	const scene = new THREE.Scene()
	scene.add(...objects)
	scene.updateMatrixWorld(true)
	return raycastIntersection(click, cam, scene, {
		filterMesh: (child) => (child.isMesh || child.isPoints || isDrawingLine(child)) && child.visible,
		useCache: false,
	})
}

test('a click near the end of a line is that end, exactly', () => {
	const hit = pick(clickAt(7), camera(), lines([0, 0, 0], [-4, 0, 0]))

	expect(hit.toArray()).toEqual([0, 0, 0])
})

test('a corner wins over the line the click is nearer to', () => {
	const hit = pick(clickAt(8, 1), camera(), lines([0, 0, 0], [4, 0, 0], [0, 0, 0], [0, 4, 0]))

	expect(hit.toArray()).toEqual([0, 0, 0])
})

test('along a line it is the point on the line', () => {
	const hit = pick(clickAt(0, 4), camera(), lines([-4, 0, 0], [4, 0, 0]))

	expect(hit.x).toBeCloseTo(0, 5)
	expect(hit.y).toBeCloseTo(0, 5)
})

test('a click away from every line picks nothing', () => {
	expect(pick(clickAt(0, 8), camera(), lines([-4, 0, 0], [4, 0, 0]))).toBeNull()
	expect(pick(clickAt(12), camera(), lines([0, 0, 0], [-4, 0, 0]))).toBeNull()
})

test('the reach is in pixels, at any size of drawing', () => {
	for (const scale of [0.01, 1, 5000]) {
		const hit = pick(clickAt(7), camera(scale), lines([0, 0, 0], [-4 * scale, 0, 0]))

		expect(hit.toArray()).toEqual([0, 0, 0])
	}
})

test('the reach is in pixels when the drawing is scaled', () => {
	const drawing = lines([0, 0, 0], [-400, 0, 0])
	drawing.scale.setScalar(0.01)

	expect(pick(clickAt(7), camera(), drawing).toArray()).toEqual([0, 0, 0])
	expect(pick(clickAt(12), camera(), drawing)).toBeNull()
})

test('close up on one end of a long line', () => {
	const hit = pick(clickAt(7), camera(), lines([0, 0, 0], [-4000, 0, 0]))

	expect(hit.toArray()).toEqual([0, 0, 0])
})

test('a filled area is picked where no line is near, and a line over it before it', () => {
	const area = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial())

	expect(pick(clickAt(0, 20), camera(), area, lines([-3, 0, 0], [3, 0, 0])).y).toBeCloseTo(20 * PX, 3)
	expect(pick(clickAt(0, 4), camera(), area, lines([-3, 0, 0], [3, 0, 0])).y).toBeCloseTo(0, 5)
})

test('a line behind a surface is not picked through it', () => {
	const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial())
	wall.position.z = 3

	expect(pick(clickAt(0), camera(), wall, lines([0, 0, 0], [-4, 0, 0])).z).toBeCloseTo(3)
})

test('lines on a hidden layer are not picked', () => {
	const layer = new THREE.Group()
	layer.add(lines([0, 0, 0], [-4, 0, 0]))
	layer.visible = false

	expect(pick(clickAt(0), camera(), layer)).toBeNull()
})

test('a model seen from over 1000 units away is picked like any other', () => {
	const plate = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshBasicMaterial())

	expect(pick(clickAt(0), camera(400), plate)).not.toBeNull()
})

test('a viewer\'s own lines are no drawing', () => {
	expect(isDrawingLine(new THREE.LineSegments())).toBe(false)
})
