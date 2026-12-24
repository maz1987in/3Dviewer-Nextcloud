/**
 * Measuring on a surface: a click near a corner or an edge is on it, whatever made the click,
 * and only on one that can be seen.
 */
const THREE = require('three')
const { useMeasurement } = require('../../../src/composables/useMeasurement.js')
const { useAnnotation } = require('../../../src/composables/useAnnotation.js')
const { clearRaycastCache } = require('../../../src/utils/modelScaleUtils.js')
const { setCutPlanes } = require('../../../src/utils/cutPlanes.js')

beforeAll(() => {
	window.HTMLCanvasElement.prototype.getContext = function getContext() {
		return {
			canvas: this,
			measureText: (text) => ({ width: String(text).length * 20 }),
			fillRect: () => {},
			clearRect: () => {},
			fillText: () => {},
			beginPath: () => {},
			rect: () => {},
			fill: () => {},
		}
	}
})
beforeEach(() => clearRaycastCache())
afterEach(() => setCutPlanes(null))

const SIZE = 800
const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: SIZE, height: SIZE }) }

function camera(from = [30, 40, 50]) {
	const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000)
	cam.position.set(...from)
	cam.lookAt(0, 0, 0)
	cam.updateMatrixWorld(true)
	return cam
}

/** A click this many pixels right of and below where a point of the scene is seen. */
function clickNear(point, cam, right, down, more = {}) {
	const at = new THREE.Vector3(...point).project(cam)
	return { clientX: (at.x + 1) / 2 * SIZE + right, clientY: (1 - at.y) / 2 * SIZE + down, target: canvas, ...more }
}

function setup(...objects) {
	const scene = new THREE.Scene()
	scene.add(...objects)
	scene.updateMatrixWorld(true)
	const measurement = useMeasurement()
	measurement.init(scene)
	measurement.toggleMeasurement()
	/** What a click places, as plain numbers; null for nothing */
	const place = (event, cam, touch) => {
		measurement.clearCurrentMeasurement()
		measurement.handleClick(event, cam, touch)
		const [placed] = measurement.points.value
		return placed ? [placed.x, placed.y, placed.z] : null
	}
	return { scene, measurement, place }
}

const box = (size = 20) => new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial())
/** As an STL holds it: three vertices of its own for every triangle */
const loose = (mesh) => new THREE.Mesh(mesh.geometry.toNonIndexed(), mesh.material)
const close = (point, expected, digits = 5) => point.forEach((value, i) => expect(value).toBeCloseTo(expected[i], digits))

describe('a click near a corner', () => {
	it.each([['indexed', box()], ['as an STL holds it', loose(box())]])('is the corner itself, on a box %s', (_name, mesh) => {
		const cam = camera()
		expect(setup(mesh).place(clickNear([10, 10, 10], cam, 4, 4), cam)).toEqual([10, 10, 10])
	})

	it('is the corner from just outside the outline of the part', () => {
		const cam = camera()
		// The corner at the bottom right of the picture; 5 px further out is no surface
		expect(setup(box()).place(clickNear([10, -10, -10], cam, 5, 2), cam)).toEqual([10, -10, -10])
	})

	it('measures an edge of 20 as 20, clicked 6 px from both its ends', () => {
		const cam = camera()
		const { measurement } = setup(box())
		measurement.handleClick(clickNear([10, 10, 10], cam, -5, 3), cam)
		measurement.handleClick(clickNear([10, -10, 10], cam, -5, -3), cam)
		expect(measurement.measurements.value[0].distance).toBe(20)
	})

	it('is a free point further away, and with Shift held', () => {
		const cam = camera([0, 0, 60])
		const { place } = setup(box())
		const far = place(clickNear([10, 10, 10], cam, -40, 40), cam)
		expect(far[2]).toBeCloseTo(10, 5)
		expect(far[0]).toBeLessThan(9)
		const free = place(clickNear([10, 10, 10], cam, -4, 4, { shiftKey: true }), cam)
		expect(free[0]).toBeLessThan(9.99)
	})

	it('is a free point with snapping turned off, for a finger that holds no Shift', () => {
		const cam = camera()
		const { measurement, scene, place } = setup(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial()))
		const near = clickNear([10, 10, 10], cam, -3, 4)
		measurement.previewSnap(near, cam)
		expect(scene.getObjectByName('measurementSnap')).toBeDefined()
		measurement.setSnapping(false)
		expect(measurement.snapping.value).toBe(false)
		// What was marked under the pointer is no longer what a click picks
		expect(scene.getObjectByName('measurementSnap')).toBeUndefined()
		measurement.previewSnap(near, cam)
		expect(scene.getObjectByName('measurementSnap')).toBeUndefined()
		expect(place(near, cam, true)).not.toEqual([10, 10, 10])
		measurement.setSnapping(true)
		expect(place(near, cam, true)).toEqual([10, 10, 10])
	})

	it('reaches further for a finger', () => {
		const cam = camera([0, 0, 60])
		const { place } = setup(box())
		const click = clickNear([10, 10, 10], cam, -10, 10)
		expect(place(click, cam)[0]).toBeLessThan(9.99)
		expect(place(click, cam, true)).toEqual([10, 10, 10])
	})

	it('is where the part is drawn when it is moved, turned and scaled', () => {
		const cam = camera()
		const mesh = box(1)
		mesh.scale.setScalar(20)
		mesh.position.set(3, 0, 0)
		mesh.rotation.y = 0.3
		mesh.updateMatrixWorld(true)
		const corner = new THREE.Vector3(0.5, 0.5, 0.5).applyMatrix4(mesh.matrixWorld).toArray()
		close(setup(mesh).place(clickNear(corner, cam, 4, 4), cam), corner)
	})

	it('works in a parallel view', () => {
		const cam = new THREE.OrthographicCamera(-30, 30, 30, -30, 0.1, 1000)
		cam.position.set(30, 40, 50)
		cam.lookAt(0, 0, 0)
		cam.updateMatrixWorld(true)
		expect(setup(box()).place(clickNear([10, 10, 10], cam, 4, 4), cam)).toEqual([10, 10, 10])
	})

	it('reads vertices kept as whole numbers, as a compressed glTF does', () => {
		const cam = camera()
		const mesh = box(2)
		const { array } = mesh.geometry.getAttribute('position')
		mesh.geometry.setAttribute('position', new THREE.BufferAttribute(Int16Array.from(array, (value) => value * 32767), 3, true))
		mesh.scale.setScalar(10)
		mesh.updateMatrixWorld(true)
		close(setup(mesh).place(clickNear([10, 10, 10], cam, 4, 4), cam), [10, 10, 10])
	})
})

describe('a click near an edge', () => {
	it('is on the edge', () => {
		const cam = camera([0, 0, 60])
		const point = setup(box()).place(clickNear([10, 2, 10], cam, -5, 0), cam)
		close(point, [10, 2, 10], 1)
		expect(point[0]).toBe(10)
		expect(point[2]).toBe(10)
	})

	it('is not on the line between two triangles of a flat face', () => {
		const cam = camera([0, 0, 60])
		// The face's diagonal runs through its middle
		const point = setup(box()).place(clickNear([0, 0, 10], cam, 3, 0), cam)
		expect(point[0]).toBeGreaterThan(0.05)
		expect(point[1]).toBeCloseTo(0, 5)
	})

	it('is not on a vertex a flat face is only divided at', () => {
		const cam = camera([0, 0, 60])
		const plate = new THREE.Mesh(new THREE.PlaneGeometry(20, 20, 8, 8), new THREE.MeshBasicMaterial())
		const point = setup(plate).place(clickNear([2.5, 2.5, 0], cam, 4, 3), cam)
		expect(Math.hypot(point[0] - 2.5, point[1] - 2.5)).toBeGreaterThan(0.1)
	})

	it('is on the rim of a cylinder, which has no corners, and free on its wall', () => {
		const cam = camera([0, 60, 20])
		const { place } = setup(new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 20, 32), new THREE.MeshBasicMaterial()))
		// Beside a vertex of the rim, along it
		const at = (angle, y = 10) => [10 * Math.sin(angle), y, 10 * Math.cos(angle)]
		const rim = place(clickNear(at(0.05), cam, 0, 3), cam)
		expect(rim[1]).toBeCloseTo(10, 5)
		expect(Math.hypot(rim[0], rim[2])).toBeGreaterThan(10 * Math.cos(Math.PI / 32) - 1e-4)
		expect(Math.abs(rim[0])).toBeGreaterThan(0.1)
		const side = camera([0, 0, 60])
		const wall = place(clickNear(at(0, 0), side, 3, 0), side)
		expect(wall[0]).toBeGreaterThan(0.1)
	})
})

describe('only what can be seen', () => {
	it('is not a corner behind the surface clicked', () => {
		const cam = camera([0, 0, 60])
		const hidden = box(4)
		hidden.position.z = -20
		hidden.updateMatrixWorld(true)
		const point = setup(box(), hidden).place(clickNear([2, 2, -18], cam, 2, 2), cam)
		expect(point[2]).toBeCloseTo(10, 5)
	})

	it('is no corner of a hidden part', () => {
		const cam = camera([0, 0, 60])
		const hidden = box(4)
		hidden.position.z = 20
		hidden.visible = false
		const point = setup(box(), hidden).place(clickNear([2, 2, 22], cam, 2, 2), cam)
		expect(point[2]).toBeCloseTo(10, 5)
	})

	it('is no corner the cross-section cuts away, and one seen through the cut', () => {
		const cam = camera([0, 0, 60])
		const behind = box(4)
		behind.position.z = -20
		const { place } = setup(box(), behind)
		setCutPlanes(() => [new THREE.Plane(new THREE.Vector3(0, 0, -1), -12)])
		expect(place(clickNear([2, 2, -18], cam, 2, 2), cam)).toEqual([2, 2, -18])
		expect(place(clickNear([10, 10, 10], cam, -3, 3), cam)).toBeNull()
	})
})

it('leaves a note where it was clicked', () => {
	const cam = camera([0, 0, 60])
	const { scene } = setup(box())
	const annotation = useAnnotation()
	annotation.init(scene)
	annotation.setCanAdd?.(true)
	annotation.toggleAnnotation()
	annotation.handleClick(clickNear([10, 10, 10], cam, -4, 4), cam)
	expect(annotation.annotations.value).toHaveLength(1)
	expect(annotation.annotations.value[0].point.x).toBeLessThan(9.99)
})
