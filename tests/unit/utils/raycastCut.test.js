/**
 * Picking with the cross-section on: a click lands on what is drawn, never on the part of
 * the model the cut takes away. Measurement, notes, Parts and Lay on a face all pick so.
 */
import * as THREE from 'three'
import { raycastHit, raycastIntersection } from '../../../src/utils/modelScaleUtils.js'
import { setCutPlanes } from '../../../src/utils/cutPlanes.js'

/** A click in the middle of a 100 × 100 canvas. */
const click = { clientX: 50, clientY: 50, target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) } }

function camera() {
	const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 1000)
	cam.position.set(0, 0, 10)
	cam.lookAt(0, 0, 0)
	cam.updateMatrixWorld(true)
	return cam
}

/** Two 2-unit boxes on the line of sight: the near one at z 3, the far one at z -3. */
function twoBoxes() {
	const scene = new THREE.Scene()
	const near = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial())
	near.position.z = 3
	near.name = 'near'
	const far = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial())
	far.position.z = -3
	far.name = 'far'
	scene.add(near, far)
	scene.updateMatrixWorld(true)
	return scene
}

const options = { filterMesh: (mesh) => mesh.isMesh, useCache: false }

afterEach(() => setCutPlanes(null))

test('with no cut, the nearest surface is picked', () => {
	expect(raycastHit(click, camera(), twoBoxes(), options).object.name).toBe('near')
})

test('a surface the cut takes away is passed through, to the first one drawn', () => {
	// Keeps what is below z 0: the near box is cut away
	const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
	setCutPlanes(() => [plane])
	const hit = raycastHit(click, camera(), twoBoxes(), options)
	expect(hit.object.name).toBe('far')
	expect(hit.point.z).toBeCloseTo(-2)
})

test('inside a cut box, only what is within every side is picked', () => {
	// The box keeps z between -2.5 and 10: both boxes' fronts are inside it, and the nearer is picked
	const sides = [new THREE.Plane(new THREE.Vector3(0, 0, 1), 2.5), new THREE.Plane(new THREE.Vector3(0, 0, -1), 10)]
	setCutPlanes(() => sides)
	expect(raycastIntersection(click, camera(), twoBoxes(), options).z).toBeCloseTo(4)
	// And one that keeps nothing on the line of sight picks nothing
	setCutPlanes(() => [new THREE.Plane(new THREE.Vector3(0, 0, 1), -50)])
	expect(raycastHit(click, camera(), twoBoxes(), options)).toBeNull()
})

test('the cut moved after it was given is the one used', () => {
	const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
	setCutPlanes(() => [plane])
	expect(raycastHit(click, camera(), twoBoxes(), options).object.name).toBe('far')
	plane.constant = 10
	expect(raycastHit(click, camera(), twoBoxes(), options).object.name).toBe('near')
})

test('a hit reached through what the cut takes away says so, and the first one drawn does not', () => {
	expect(raycastHit(click, camera(), twoBoxes(), options).throughCut).toBe(false)
	const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)
	setCutPlanes(() => [plane])
	expect(raycastHit(click, camera(), twoBoxes(), options).throughCut).toBe(true)
})
