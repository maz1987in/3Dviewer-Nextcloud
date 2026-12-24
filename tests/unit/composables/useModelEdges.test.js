/**
 * Whose edges are drawn: the models asked for, and never one that has gone.
 */
import * as THREE from 'three'
import { useModelEdges } from '../../../src/composables/useModelEdges.js'

jest.mock('../../../src/edges/createEdgesWorker.js', () => ({ createEdgesWorker: jest.fn() }))

const model = () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())
const drawnIn = (scene) => scene.children.filter((child) => child.name === 'model-edges')

test('they are drawn for each model asked for, once, and taken away with it', async () => {
	const scene = new THREE.Scene()
	const [open, compared] = [model(), model()]
	const edges = useModelEdges()
	await edges.show(scene, [open, null])
	const [first] = drawnIn(scene)
	await edges.show(scene, [open, compared])
	expect(drawnIn(scene)).toHaveLength(2)
	expect(drawnIn(scene)[0]).toBe(first)
	await edges.show(scene, [compared])
	expect(drawnIn(scene)).toHaveLength(1)
	expect(first.parent).toBeNull()
	edges.clear()
	expect(drawnIn(scene)).toEqual([])
})

test('a model that goes before they are found gets none', async () => {
	const scene = new THREE.Scene()
	const edges = useModelEdges()
	const drawing = edges.show(scene, [model()])
	edges.clear()
	await drawing
	expect(drawnIn(scene)).toEqual([])
})

test('too large a model gets none, and that is no error', async () => {
	const scene = new THREE.Scene()
	await useModelEdges({ limits: { triangles: 1, meshes: 1 } }).show(scene, [model()])
	expect(drawnIn(scene)).toEqual([])
})
