/**
 * What useCamera's render() asks of the graphics card on each frame: one drawing, with the
 * matrices that tools set by hand left as they are, and one more only to recover from an error.
 */
import * as THREE from 'three'
import { useCamera } from '../../../src/composables/useCamera.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/** As three.js's renderer: it brings the matrices up to date itself, then draws. */
function fakeRenderer() {
	return {
		render: jest.fn((scene, camera) => {
			scene.updateMatrixWorld()
			camera.updateMatrixWorld()
		}),
	}
}

function setup() {
	const camera = useCamera()
	camera.initCamera(800, 600, false)
	const scene = new THREE.Scene()
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
	scene.add(mesh)
	return { camera, scene, mesh, renderer: fakeRenderer() }
}

it('draws the scene once for each frame', () => {
	const { camera, scene, renderer } = setup()
	camera.render(renderer, scene)
	expect(renderer.render).toHaveBeenCalledTimes(1)
	camera.render(renderer, scene)
	expect(renderer.render).toHaveBeenCalledTimes(2)
})

it('draws a part where it was moved to since the last frame', () => {
	const { camera, scene, mesh, renderer } = setup()
	camera.render(renderer, scene)
	mesh.position.set(1, 2, 3)
	camera.render(renderer, scene)
	expect(new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).toArray()).toEqual([1, 2, 3])
})

/** Placed as Compare's scan colours and the AR floor ring are: by its matrix, not its position. */
function placedByMatrix(scene) {
	const group = new THREE.Group()
	group.matrixAutoUpdate = false
	group.matrix.makeTranslation(-7, 0, 2)
	group.matrixWorldNeedsUpdate = true
	const child = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
	group.add(child)
	scene.add(group)
	return { group, at: () => new THREE.Vector3().setFromMatrixPosition(child.matrixWorld).toArray() }
}

it('leaves an object placed by its matrix where it was put', () => {
	const { camera, scene, renderer } = setup()
	const { at } = placedByMatrix(scene)
	camera.render(renderer, scene)
	expect(at()).toEqual([-7, 0, 2])
})

it('leaves it there while recovering from a broken matrix too', () => {
	const { camera, scene, renderer } = setup()
	const { at } = placedByMatrix(scene)
	renderer.render.mockImplementationOnce(() => { throw new TypeError("Cannot read properties of undefined (reading 'multiplyMatrices')") })
	camera.render(renderer, scene)
	expect(renderer.render).toHaveBeenCalledTimes(2)
	expect(at()).toEqual([-7, 0, 2])
})

it('draws again, once, after giving a shape its bounds back', () => {
	const { camera, scene, renderer } = setup()
	renderer.render.mockImplementationOnce(() => { throw new TypeError("Cannot read properties of null (reading 'center')") })
	camera.render(renderer, scene)
	expect(renderer.render).toHaveBeenCalledTimes(2)
})

it('hides a mesh that has no shape, so the rest is drawn', () => {
	const { camera, scene, mesh, renderer } = setup()
	mesh.geometry = null
	camera.render(renderer, scene)
	expect(mesh.visible).toBe(false)
	expect(renderer.render).toHaveBeenCalledTimes(1)
})
