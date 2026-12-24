/**
 * Markers and labels keep to their size on the screen as the view comes near: at a door in a
 * 60 m building, a label sized to the building alone is a 2.4 m sign where the door should be.
 */

import * as THREE from 'three'
import { useAnnotation } from '../../src/composables/useAnnotation.js'
import { useMeasurement } from '../../src/composables/useMeasurement.js'
import { noteAt } from '../../src/utils/markerPick.js'
import { fitToScreen, readyMarkers, worldPerPixel } from '../../src/utils/markerScale.js'

const HEIGHT = 600
let drawn = []

// jsdom has no 2D canvas: without this the label code draws none, and says nothing
beforeAll(() => {
	window.HTMLCanvasElement.prototype.getContext = function getContext() {
		return {
			canvas: this,
			measureText: (text) => ({ width: String(text).length * 20 }),
			fillText: (text) => drawn.push(text),
			beginPath: () => {},
			rect: () => {},
			fill: () => {},
		}
	}
})
beforeEach(() => { drawn = [] })

const building = () => {
	const scene = new THREE.Scene()
	const model = new THREE.Mesh(new THREE.BoxGeometry(60, 12, 1), new THREE.MeshBasicMaterial())
	scene.add(model)
	return scene
}
const seenFrom = (distance, at = new THREE.Vector3()) => {
	const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.01, 1000)
	camera.position.copy(at).add(new THREE.Vector3(0, 0, distance))
	camera.lookAt(at)
	camera.updateMatrixWorld()
	return { camera, height: HEIGHT, target: at }
}
const fit = (scene, view) => scene.traverse((object) => fitToScreen(object, view))
const onScreen = (mesh, size, { camera }) => size * mesh.scale.x / worldPerPixel(camera, mesh.position, HEIGHT)
const labelHeight = (mesh) => mesh.geometry.parameters.height

const annotated = (scene, text = 'Handle') => {
	const tool = useAnnotation()
	tool.init(scene)
	return tool.addAnnotationFromNote(new THREE.Vector3(5, 1, 0.5), text, { noteId: 1 })
}

describe('an annotation', () => {
	test('is a small marker with its label above it, however near the view is', () => {
		const scene = building()
		const { point, pointMesh, textMesh } = annotated(scene)
		const view = seenFrom(5, point)
		fit(scene, view)

		const radius = onScreen(pointMesh, pointMesh.geometry.parameters.radius, view)
		const height = onScreen(textMesh, labelHeight(textMesh), view)
		expect(radius).toBeCloseTo(7)
		expect(height).toBeCloseTo(32)

		// Nothing of the label is on the marker
		const middle = (textMesh.position.y - point.y) / worldPerPixel(view.camera, point, HEIGHT)
		expect(middle - height / 2).toBeGreaterThanOrEqual(radius)
		expect(middle - height / 2).toBeLessThan(radius + 6)
	})

	test('is no larger than its share of the model from far away', () => {
		const scene = building()
		const { pointMesh, textMesh } = annotated(scene)
		fit(scene, seenFrom(2000))
		expect(pointMesh.scale.x).toBe(1)
		expect(textMesh.scale.x).toBe(1)
		expect(labelHeight(textMesh)).toBeCloseTo(60 * 0.04)
	})

	test('is its share of the model again in a headset, which has no screen to keep to', () => {
		const scene = building()
		const { point, pointMesh } = annotated(scene)
		fit(scene, seenFrom(5, point))
		fit(scene, { ...seenFrom(5, point), height: 0 })
		expect(pointMesh.scale.x).toBe(1)
	})

	test('stays above its marker when the note moves with the model', () => {
		const scene = building()
		const { point, textMesh } = annotated(scene)
		point.set(-20, 3, 0.5)
		fit(scene, seenFrom(5, new THREE.Vector3(-20, 3, 0.5)))
		expect(textMesh.position.x).toBeCloseTo(-20)
		expect(textMesh.position.y).toBeGreaterThan(3)
		expect(textMesh.position.y).toBeLessThan(4)
	})

	test('shows the start of a long text on its label: the whole of it is in the panel', () => {
		annotated(building(), `${'word '.repeat(30)}\nend`)
		const [label] = drawn
		expect(label.length).toBeLessThanOrEqual(41)
		expect(label).toMatch(/^word word .*word…$/)
	})

	test('is found by a click on its label', () => {
		const scene = building()
		const note = annotated(scene)
		const view = seenFrom(5, note.point)
		fit(scene, view)
		const event = (x, y) => ({ target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: HEIGHT }) }, clientX: 400 + x, clientY: 300 - y })
		expect(noteAt([note], event(20, 25), view.camera)).toBe(note)
		expect(noteAt([note], event(20, 60), view.camera)).toBeNull()
		expect(noteAt([note], event(-120, 25), view.camera)).toBeNull()
		note.textMesh.visible = false
		note.pointMesh.visible = false
		expect(noteAt([note], event(20, 25), view.camera)).toBeNull()
	})
})

describe('for each frame, in the full viewer and the light one', () => {
	const viewer = (camera, height, xr = {}) => ({ camera, controls: null, renderer: { xr, domElement: { clientHeight: height } } })

	test('markers and labels are sized to the screen, and labels face the viewer', () => {
		const scene = building()
		const { point, pointMesh, textMesh } = annotated(scene)
		const { camera } = seenFrom(5, point)
		readyMarkers(scene, viewer(camera, HEIGHT))
		expect(onScreen(pointMesh, pointMesh.geometry.parameters.radius, { camera })).toBeCloseTo(7)
		const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(textMesh.quaternion)
		expect(facing.angleTo(camera.position.clone().sub(textMesh.position))).toBeCloseTo(0, 5)
	})

	test('they are their share of the model in a headset', () => {
		const scene = building()
		const { point, pointMesh } = annotated(scene)
		readyMarkers(scene, viewer(seenFrom(5, point).camera, HEIGHT, { isPresenting: true }))
		expect(pointMesh.scale.x).toBe(1)
	})
})

describe('a measurement', () => {
	test('has a line as thin as a line where the view is turned to, as long as what it measures', () => {
		const scene = building()
		const tool = useMeasurement()
		tool.init(scene)
		const item = tool.addMeasurementFromNote(new THREE.Vector3(-30, 0, 0.5), new THREE.Vector3(30, 0, 0.5), { noteId: 2 })
		const line = scene.getObjectByName(`measurementLine_${item.id}`)
		const view = seenFrom(5, item.point2)
		fit(scene, view)

		const radius = line.geometry.parameters.radiusTop * line.scale.x / worldPerPixel(view.camera, item.point2, HEIGHT)
		expect(radius).toBeCloseTo(2)
		expect(line.scale.z).toBe(line.scale.x)
		expect(line.scale.y).toBe(1)
	})

	test('has its reading above the line', () => {
		const scene = building()
		const tool = useMeasurement()
		tool.init(scene)
		const { midpoint } = tool.addMeasurementFromNote(new THREE.Vector3(-1, 0, 0.5), new THREE.Vector3(1, 0, 0.5), { noteId: 2 })
		const text = scene.getObjectByName('measurementText')
		const view = seenFrom(5, midpoint)
		fit(scene, view)
		expect(onScreen(text, labelHeight(text), view)).toBeCloseTo(32)
		expect((text.position.y - midpoint.y) / worldPerPixel(view.camera, midpoint, HEIGHT)).toBeGreaterThan(16)
	})
})
