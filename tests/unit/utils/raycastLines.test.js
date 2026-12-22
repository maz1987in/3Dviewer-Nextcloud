/**
 * Picking on a drawing: a click lands on the end of a line when one is near, otherwise on
 * the line, so that what is measured is what was drawn.
 */
import * as THREE from 'three'
import { isDrawingLine, raycastIntersection } from '../../../src/utils/modelScaleUtils.js'
import { recordCurves } from '../../../src/drawings/curveCentres.js'
import { setCutPlanes } from '../../../src/utils/cutPlanes.js'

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

/** A circle of radius `r` about (x, y), with its curve recorded as buildDrawing records it. */
function hole(x, y, r) {
	const coords = []
	for (let i = 0; i < 72; i++) {
		const [a, b] = [i, i + 1].map((k) => k * Math.PI / 36)
		coords.push([x + r * Math.cos(a), y + r * Math.sin(a), 0], [x + r * Math.cos(b), y + r * Math.sin(b), 0])
	}
	const object = lines(...coords)
	recordCurves(object, { centres: new Float32Array([x, y, 0]), inner: new Uint8Array(144).fill(1) })
	return object
}

test('a click near the middle of a hole is its centre, though no line is there', () => {
	expect(pick(clickAt(5, 3), camera(), hole(0, 0, 4)).toArray()).toEqual([0, 0, 0])
	expect(pick(clickAt(15), camera(), hole(0, 0, 4))).toBeNull()
})

test('a point along a circle is no end: a click on it is on the circle', () => {
	const r = 30 * PX
	const hit = pick(clickAt(30, 3), camera(), hole(0, 0, r))

	// On a segment of it, which lies a little inside the circle
	expect(Math.hypot(hit.x, hit.y)).toBeCloseTo(r, 2)
	expect(hit.y).not.toBeCloseTo(0, 3)
})

test('the nearer of a centre and the end of a line', () => {
	const end = () => lines([20 * PX, 0, 0], [3, 0, 0])

	expect(pick(clickAt(7), camera(), hole(0, 0, 4 * PX), end()).toArray()).toEqual([0, 0, 0])
	expect(pick(clickAt(14), camera(), hole(0, 0, 4 * PX), end()).toArray()).toEqual([20 * PX, 0, 0].map(Math.fround))
})

test('a centre wins over the line the click is nearer to, as an end does', () => {
	expect(pick(clickAt(8), camera(), hole(0, 0, 9 * PX)).toArray()).toEqual([0, 0, 0])
})

test('a centre is where its lines are when the drawing is moved', () => {
	const drawing = hole(0, 0, 50)
	drawing.scale.setScalar(0.01)
	drawing.position.set(1, 0, 0)
	const hit = pick(clickAt(1 / PX + 3), camera(), drawing)

	expect(hit.x).toBeCloseTo(1, 6)
	expect(hit.y).toBeCloseTo(0, 6)
})

test('no centre on a hidden layer, cut away, or behind a surface', () => {
	const layer = new THREE.Group()
	layer.add(hole(0, 0, 2))
	layer.visible = false
	expect(pick(clickAt(3), camera(), layer)).toBeNull()

	setCutPlanes(() => [new THREE.Plane(new THREE.Vector3(1, 0, 0), -1)])
	try {
		expect(pick(clickAt(3), camera(), hole(0, 0, 2))).toBeNull()
	} finally {
		setCutPlanes(null)
	}

	const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial())
	wall.position.z = 3
	expect(pick(clickAt(3), camera(), wall, hole(0, 0, 2)).z).toBeCloseTo(3)
})

test('a viewer\'s own lines are no drawing', () => {
	expect(isDrawingLine(new THREE.LineSegments())).toBe(false)
})
