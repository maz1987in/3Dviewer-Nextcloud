const THREE = require('three')
const { useAnnotation } = require('../../../src/composables/useAnnotation.js')
const { useMeasurement } = require('../../../src/composables/useMeasurement.js')

/*
 * Exploded view moves the parts inside the model root. A note follows the part it is on;
 * a point on no part follows the root, as before.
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

function twoParts() {
	const scene = new THREE.Scene()
	const root = new THREE.Group()
	const left = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
	const right = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
	right.position.x = 2
	root.add(left, right)
	scene.add(root)
	scene.updateMatrixWorld(true)
	return { scene, root, left, right }
}

// As Exploded view gives them, read whenever asked: each part as it is now, and together
const partsOf = (meshes, together = {}) => () => meshes.map((mesh) => {
	mesh.updateWorldMatrix(true, false)
	return { mesh, placement: mesh.matrixWorld.clone(), assembled: together[mesh.uuid] ?? mesh.matrixWorld.clone() }
})

const close = (actual, expected) => {
	expect(actual.x).toBeCloseTo(expected.x)
	expect(actual.y).toBeCloseTo(expected.y)
	expect(actual.z).toBeCloseTo(expected.z)
}

describe('an annotation follows its part', () => {
	test('as the part moves away, and the one on the other part stays', () => {
		const { scene, root, left, right } = twoParts()
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		const onRight = a.addAnnotationPoint(new THREE.Vector3(2.5, 0, 0))
		const onLeft = a.addAnnotationPoint(new THREE.Vector3(-0.5, 0.2, 0))

		a.followParts(partsOf([left, right]))
		right.position.x = 5
		a.follow()

		close(onRight.point, { x: 5.5, y: 0, z: 0 })
		close(onRight.pointMesh.position, { x: 5.5, y: 0, z: 0 })
		close(onLeft.point, { x: -0.5, y: 0.2, z: 0 })
	})

	test('drawn while the parts are apart, it is drawn on its part where the part is', () => {
		const { scene, root, left, right } = twoParts()
		const together = { [right.uuid]: right.matrixWorld.clone() }
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		// Told before the parts move, as Exploded view does
		a.followParts(partsOf([left, right], together))
		right.position.x = 5
		a.follow()

		// A stored note: its point is where it is on the model with the parts together
		const item = a.addAnnotationFromNote(new THREE.Vector3(2.5, 0, 0), 'Stored', { noteId: 1, author: null, saveState: 'saved' })

		close(item.point, { x: 5.5, y: 0, z: 0 })
		close(item.pointMesh.position, { x: 5.5, y: 0, z: 0 })
	})

	test('on no part, it follows the root, not a part', () => {
		const { scene, root, left, right } = twoParts()
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		const item = a.addAnnotationPoint(new THREE.Vector3(10, 10, 10))
		a.followParts(partsOf([left, right]))

		right.position.x = 5
		a.follow()
		close(item.point, { x: 10, y: 10, z: 10 })

		root.position.y = 1
		a.follow()
		close(item.point, { x: 10, y: 11, z: 10 })
	})

	test('on a part, it still follows the root', () => {
		const { scene, root, left, right } = twoParts()
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		a.followParts(partsOf([left, right]))
		const item = a.addAnnotationPoint(new THREE.Vector3(2.5, 0, 0))

		root.position.z = 4
		a.follow()

		close(item.point, { x: 2.5, y: 0, z: 4 })
	})

	test('the parts of a model since replaced are not followed', () => {
		const { scene, root, left, right } = twoParts()
		const state = { root }
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => state.root)
		a.followParts(partsOf([left, right]))

		state.root = new THREE.Group()
		scene.add(state.root)
		const item = a.addAnnotationPoint(new THREE.Vector3(2.5, 0, 0))
		right.position.x = 5
		a.follow()

		close(item.point, { x: 2.5, y: 0, z: 0 })
	})
})

describe('a measurement follows its parts', () => {
	test('a diameter goes with the part its circle is on, where its sides leave some of it off the surface', () => {
		const { scene, root, left } = twoParts()
		// Nine sides: opposite a corner is the middle of a side, inside the circle
		const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 9), new THREE.MeshBasicMaterial())
		shaft.position.set(6, 0, 0)
		root.add(shaft)
		scene.updateMatrixWorld(true)
		const together = { [shaft.uuid]: shaft.matrixWorld.clone() }
		const points = [[6, 0.5, 1], [6, 0.5, -1], [7, 0.5, 0]].map((p) => new THREE.Vector3(...p))
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		const before = m.addMeasurement('diameter', points)
		m.followParts(partsOf([left, shaft], together))
		shaft.position.y = 5
		m.follow()
		expect(before.distance).toBeCloseTo(2)
		close(before.midpoint, { x: 6, y: 5.5, z: 0 })
		// And one drawn from its note while the parts are apart
		const stored = m.addDiameterFromNote(points, { noteId: 1, author: null, saveState: 'saved' })
		expect(stored.distance).toBeCloseTo(2)
		close(stored.midpoint, { x: 6, y: 5.5, z: 0 })
		close(scene.getObjectByName(`measurementRing_${stored.id}`).position, { x: 6, y: 5.5, z: 0 })
	})

	test('a distance from one part to another stretches with them', () => {
		const { scene, root, left, right } = twoParts()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		const item = m.addMeasurementFromNote(new THREE.Vector3(-0.5, 0, 0), new THREE.Vector3(2.5, 0, 0), { noteId: 2, author: null, saveState: 'saved' })

		m.followParts(partsOf([left, right]))
		right.position.x = 5
		m.follow()

		close(item.point1, { x: -0.5, y: 0, z: 0 })
		close(item.point2, { x: 5.5, y: 0, z: 0 })
		expect(item.distance).toBeCloseTo(6)
		const leg = scene.getObjectByName(`measurementLine_${item.id}`)
		close(leg.position, { x: 2.5, y: 0, z: 0 })
		expect(leg.scale.y).toBeCloseTo(2)
		const markers = scene.getObjectByName('measurementGroup').children.filter(c => c.name.startsWith('measurementPoint'))
		expect(markers.map(c => c.position.x).sort((p, q) => p - q)).toEqual([-0.5, 5.5])
	})

	test('a distance clicked while the parts are apart follows them as they come together', () => {
		const { scene, root, left, right } = twoParts()
		const m = useMeasurement()
		m.init(scene)
		m.followModel(() => root)
		m.followParts(partsOf([left, right]))
		right.position.x = 5
		m.follow()

		m.addMeasurementPoint(new THREE.Vector3(-0.5, 0, 0))
		m.addMeasurementPoint(new THREE.Vector3(5.5, 0, 0))
		right.position.x = 2
		m.follow()

		const item = m.measurements.value[0]
		close(item.point2, { x: 2.5, y: 0, z: 0 })
		expect(item.distance).toBeCloseTo(3)
	})
})

describe('with Exploded view itself', () => {
	const { useExplodedView } = require('../../../src/composables/useExplodedView.js')

	function exploded() {
		const { scene, root, left, right } = twoParts()
		const view = useExplodedView()
		const a = useAnnotation()
		a.init(scene)
		a.followModel(() => root)
		view.onBeforeMove(() => a.followParts(view.parts))
		view.init(root)
		return { scene, root, left, right, view, a }
	}

	test('a note opened while the parts are apart is on its part, and back with it', () => {
		const { right, view, a } = exploded()
		view.toggle()
		const rightFace = () => right.localToWorld(new THREE.Vector3(0.5, 0, 0))

		const item = a.addAnnotationFromNote(new THREE.Vector3(2.5, 0, 0), 'Stored', { noteId: 1, author: null, saveState: 'saved' })
		close(item.point, rightFace())

		view.setFactor(0)
		a.follow()
		close(item.point, { x: 2.5, y: 0, z: 0 })
	})

	test('a click on no part is left where it was clicked, and no part passing it takes it', () => {
		const { view, a } = exploded()
		view.toggle()
		// Where the right part's face is with the parts together, and nothing is now
		const item = a.addAnnotationPoint(new THREE.Vector3(2.5, 0, 0))
		close(item.point, { x: 2.5, y: 0, z: 0 })

		// The parts come together: the right part's face passes through the point, and on
		view.setFactor(0)
		a.follow()
		view.setFactor(1)
		a.follow()

		close(item.point, { x: 2.5, y: 0, z: 0 })
	})
})

