/**
 * The first hit drawn, out of a raycaster's: what a hover reading or a pick reads with the
 * cross-section on, as clicks do (raycastCut.test.js).
 */
import * as THREE from 'three'
import { firstDrawn } from '../../../src/utils/modelScaleUtils.js'
import { setCutPlanes } from '../../../src/utils/cutPlanes.js'

const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())
const overlay = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())
overlay.userData.viewerOverlay = true
const at = (z, object = mesh) => ({ point: new THREE.Vector3(0, 0, z), object })

afterEach(() => setCutPlanes(null))

test('with no cut, the first hit accepted', () => {
	const hits = [at(4, overlay), at(2), at(-2)]
	expect(firstDrawn(hits)).toBe(hits[0])
	expect(firstDrawn(hits, (hit) => !hit.object.userData.viewerOverlay)).toBe(hits[1])
	expect(firstDrawn(hits).throughCut).toBe(false)
	expect(firstDrawn([])).toBeNull()
})

test('with a cut, the first accepted that the cut keeps, said to be reached through it', () => {
	// Keeps what is below z 0
	setCutPlanes(() => [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)])
	const hits = [at(4, overlay), at(2), at(-1, overlay), at(-2)]
	expect(firstDrawn(hits)).toBe(hits[2])
	expect(firstDrawn(hits, (hit) => !hit.object.userData.viewerOverlay)).toBe(hits[3])
	expect(firstDrawn(hits).throughCut).toBe(true)
	expect(firstDrawn([at(3), at(2)])).toBeNull()
})

test('a scan\'s hit is kept or cut by its point, not by where the ray passed it', () => {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5], 3))
	const cloud = new THREE.Points(geometry, new THREE.PointsMaterial())
	cloud.updateMatrixWorld(true)
	setCutPlanes(() => [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)])
	// The ray passed it at z 0.2, on the side cut away; the point itself is kept
	const hit = { point: new THREE.Vector3(0, 0, 0.2), object: cloud, index: 0 }
	expect(firstDrawn([hit])).toBe(hit)
})

test('a part hidden, or inside a group hidden, is passed through, as it is not drawn', () => {
	const group = new THREE.Group()
	const inside = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())
	group.add(inside)
	group.visible = false
	const hidden = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial())
	hidden.visible = false
	const hits = [at(4, inside), at(3, hidden), at(2)]
	expect(firstDrawn(hits)).toBe(hits[2])
	expect(firstDrawn(hits).throughCut).toBe(false)
	expect(firstDrawn([at(4, inside)])).toBeNull()
})
