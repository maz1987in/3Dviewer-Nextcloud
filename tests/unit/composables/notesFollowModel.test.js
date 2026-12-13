const THREE = require('three')
const { useAnnotation } = require('../../../src/composables/useAnnotation.js')
const { useMeasurement } = require('../../../src/composables/useMeasurement.js')

/*
 * The transform gizmo, Reset, Lay on a face and a scan's "up" move the model root, and the
 * markers live under the scene: they follow the root's change since they were placed.
 */

beforeAll(() => {
	window.HTMLCanvasElement.prototype.getContext = function getContext() {
		return {
			canvas: this,
			measureText: (text) => ({ width: String(text).length * 20 }),
			fillRect: () => {}, clearRect: () => {}, fillText: () => {}, beginPath: () => {}, rect: () => {}, fill: () => {},
			set fillStyle(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
		}
	}
})

function sceneWithRoot() {
	const scene = new THREE.Scene()
	const root = new THREE.Group()
	root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial()))
	scene.add(root)
	return { scene, root }
}

const close = (actual, expected) => {
	expect(actual.x).toBeCloseTo(expected.x)
	expect(actual.y).toBeCloseTo(expected.y)
	expect(actual.z).toBeCloseTo(expected.z)
}

const turnAndMove = (root) => {
	root.rotation.set(0, Math.PI / 2, 0)
	root.position.set(10, 0, 0)
}

describe('an annotation follows the model', () => {
	test('its point, marker and label move with the root', () => {
		const { scene, root } = sceneWithRoot()
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		const item = a.addAnnotationPoint(new THREE.Vector3(0.5, 0, 0))
		const above = item.textMesh.position.y - item.point.y

		turnAndMove(root)
		a.follow()

		close(item.point, { x: 10, y: 0, z: -0.5 })
		close(item.pointMesh.position, { x: 10, y: 0, z: -0.5 })
		close(item.textMesh.position, { x: 10, y: above, z: -0.5 })
	})

	test('is not moved again by a change it was placed after', () => {
		const { scene, root } = sceneWithRoot()
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		a.follow()

		turnAndMove(root)
		// Drawn through the root as it is now, before the next frame
		const item = a.addAnnotationFromNote(new THREE.Vector3(10, 0, -0.5), 'Stored', { noteId: 1, author: null, saveState: 'saved' })
		a.follow()

		close(item.point, { x: 10, y: 0, z: -0.5 })
	})
})

describe('a measurement follows the model', () => {
	const lineOf = (scene, id) => scene.getObjectByName(`measurementLine_${id}`)

	test('its points, leg and label move with the root, and the reading follows a scale', () => {
		const { scene, root } = sceneWithRoot()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		const item = m.addMeasurementFromNote(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), { noteId: 2, author: null, saveState: 'saved' })
		const label = scene.getObjectByName('measurementText')
		const labelAbove = label.position.y - item.midpoint.y

		turnAndMove(root)
		root.scale.set(2, 2, 2)
		m.follow()

		close(item.point1, { x: 10, y: 0, z: 0 })
		close(item.point2, { x: 10, y: 0, z: -2 })
		close(item.midpoint, { x: 10, y: 0, z: -1 })
		expect(item.distance).toBeCloseTo(2)
		expect(m.measurements.value[0].value).toBeCloseTo(item.distance)
		const leg = lineOf(scene, item.id)
		close(leg.position, { x: 10, y: 0, z: -1 })
		close(new THREE.Vector3(0, 1, 0).applyQuaternion(leg.quaternion), { x: 0, y: 0, z: -1 })
		expect(leg.scale.y).toBeCloseTo(2)
		close(label.position, { x: 10, y: labelAbove, z: -1 })
	})

	test('an angle keeps its reading, and its corner moves', () => {
		const { scene, root } = sceneWithRoot()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		const item = m.addAngleFromNote(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), { noteId: 3, author: null, saveState: 'saved' })
		const angle = item.angle

		turnAndMove(root)
		m.follow()

		close(item.vertex, { x: 10, y: 0, z: 0 })
		close(item.point1, { x: 10, y: 0, z: -1 })
		expect(item.angle).toBeCloseTo(angle)
	})

	test('a point picked for the next distance moves with its marker', () => {
		const { scene, root } = sceneWithRoot()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		m.addMeasurementPoint(new THREE.Vector3(0.5, 0, 0))

		root.position.set(0, 3, 0)
		m.follow()

		close(m.points.value[0], { x: 0.5, y: 3, z: 0 })
		close(scene.getObjectByName('measurementPoint_1').position, { x: 0.5, y: 3, z: 0 })
	})

	test('the second point of a distance is not moved by a change it was picked after', () => {
		const { scene, root } = sceneWithRoot()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		m.addMeasurementPoint(new THREE.Vector3(0, 0, 0))

		root.position.set(0, 3, 0)
		m.addMeasurementPoint(new THREE.Vector3(1, 3, 0))
		m.follow()

		const item = m.measurements.value[0]
		close(item.point1, { x: 0, y: 3, z: 0 })
		close(item.point2, { x: 1, y: 3, z: 0 })
	})

	test('a reading is not written again when a move leaves the distance as it was', () => {
		const { scene, root } = sceneWithRoot()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		const item = m.addMeasurementFromNote(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), { noteId: 4, author: null, saveState: 'saved' })
		const reading = { distance: item.distance, value: item.value }

		root.rotation.set(0.7, 0.2, 0)
		m.follow()

		expect({ distance: item.distance, value: item.value }).toEqual(reading)
	})

	test('moving the whole scene, as View in AR does, moves nothing again', () => {
		const { scene, root } = sceneWithRoot()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		const item = m.addMeasurementFromNote(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), { noteId: 5, author: null, saveState: 'saved' })

		scene.scale.set(0.001, 0.001, 0.001)
		m.follow()

		close(item.point2, { x: 1, y: 0, z: 0 })
	})
})

