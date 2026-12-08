/**
 * Lay on a face: the model turned so a face of it points straight down onto the bed, about
 * the middle of the model, with its lowest point kept where it was.
 */
import * as THREE from 'three'
import { layOnFace } from '../../../src/printCheck/layOnFace.js'
import { bedAxes, modelExtentMm } from '../../../src/printCheck/buildVolume.js'

/** A 2 × 1 × 3 box in a root, the root turned and moved, in a scene */
function model({ quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.9, -0.3)), position = new THREE.Vector3(5, 2, -1), scale = new THREE.Vector3(1, 1, 1), parent = null } = {}) {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 3), new THREE.MeshBasicMaterial())
	const root = new THREE.Group()
	root.add(mesh)
	root.quaternion.copy(quaternion)
	root.position.copy(position)
	root.scale.copy(scale)
	const scene = new THREE.Scene()
	;(parent ?? scene).add(root)
	if (parent) {
		scene.add(parent)
	}
	scene.updateMatrixWorld(true)
	return { scene, root, mesh }
}

/** A face's direction in the world, from its direction in the mesh's own space */
const facing = (mesh, local) => {
	mesh.updateWorldMatrix(true, false)
	return local.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize()
}

const expectVector = (actual, expected, digits = 6) => {
	expect(actual.x).toBeCloseTo(expected.x, digits)
	expect(actual.y).toBeCloseTo(expected.y, digits)
	expect(actual.z).toBeCloseTo(expected.z, digits)
}

const Y = bedAxes('y')

test('the face clicked points straight down, and the model keeps its lowest point and its middle across the bed', () => {
	const { root, mesh } = model()
	const before = modelExtentMm(root, Y, 1)
	const local = new THREE.Vector3(1, 0, 0)

	layOnFace(root, facing(mesh, local), Y)

	expectVector(facing(mesh, local), new THREE.Vector3(0, -1, 0))
	const after = modelExtentMm(root, Y, 1)
	expect(after.min.y).toBeCloseTo(before.min.y, 6)
	// The middle of the box across the bed is where it was
	expect((after.min.x + after.max.x) / 2).toBeCloseTo((before.min.x + before.max.x) / 2, 6)
	expect((after.min.z + after.max.z) / 2).toBeCloseTo((before.min.z + before.max.z) / 2, 6)
	// Lying on its 3 × 1 side, it stands 2 high
	expect(after.height).toBeCloseTo(2, 6)
})

test('a face already down leaves the model as it is', () => {
	const { root, mesh } = model({ quaternion: new THREE.Quaternion() })
	const matrix = root.matrixWorld.clone()

	layOnFace(root, facing(mesh, new THREE.Vector3(0, -1, 0)), Y)

	root.updateMatrixWorld(true)
	root.matrixWorld.elements.forEach((value, i) => expect(value).toBeCloseTo(matrix.elements[i], 9))
})

test('a face pointing up is turned over about the bed\'s width', () => {
	const { root, mesh } = model({ quaternion: new THREE.Quaternion() })
	const before = modelExtentMm(root, Y, 1)

	layOnFace(root, facing(mesh, new THREE.Vector3(0, 1, 0)), Y)

	expectVector(facing(mesh, new THREE.Vector3(0, 1, 0)), new THREE.Vector3(0, -1, 0))
	// Along the width it is as it was
	expectVector(facing(mesh, new THREE.Vector3(1, 0, 0)), new THREE.Vector3(1, 0, 0))
	expect(modelExtentMm(root, Y, 1).min.y).toBeCloseTo(before.min.y, 6)
})

test('with Z up, the face points down Z', () => {
	const Z = bedAxes('z')
	const { root, mesh } = model()
	const before = modelExtentMm(root, Z, 1)
	const local = new THREE.Vector3(0, 0, -1)

	layOnFace(root, facing(mesh, local), Z)

	expectVector(facing(mesh, local), new THREE.Vector3(0, 0, -1))
	expect(modelExtentMm(root, Z, 1).min.y).toBeCloseTo(before.min.y, 6)
})

test('under a parent that is moved and turned, the face still ends up pointing down in the world', () => {
	const parent = new THREE.Group()
	parent.position.set(-3, 1, 4)
	parent.quaternion.setFromEuler(new THREE.Euler(0, 0.7, 0.2))
	const { root, mesh } = model({ parent })
	const before = modelExtentMm(root, Y, 1)
	const local = new THREE.Vector3(0, 0, 1)

	layOnFace(root, facing(mesh, local), Y)

	expectVector(facing(mesh, local), new THREE.Vector3(0, -1, 0))
	expect(modelExtentMm(root, Y, 1).min.y).toBeCloseTo(before.min.y, 6)
})

test('a model stretched unevenly is laid on its face as it is drawn', () => {
	const { root, mesh } = model({ scale: new THREE.Vector3(3, 1, 0.5) })
	const local = new THREE.Vector3(1, 0, 0)

	layOnFace(root, facing(mesh, local), Y)

	expectVector(facing(mesh, local), new THREE.Vector3(0, -1, 0))
	expectVector(root.scale, new THREE.Vector3(3, 1, 0.5))
})

test('it gives back the transform it replaced, which puts the model back', () => {
	const { root, mesh } = model()
	const matrix = root.matrix.clone()

	const was = layOnFace(root, facing(mesh, new THREE.Vector3(0, 0, 1)), Y)
	root.position.copy(was.position)
	root.quaternion.copy(was.quaternion)
	root.scale.copy(was.scale)
	root.updateMatrix()

	root.matrix.elements.forEach((value, i) => expect(value).toBeCloseTo(matrix.elements[i], 9))
})
