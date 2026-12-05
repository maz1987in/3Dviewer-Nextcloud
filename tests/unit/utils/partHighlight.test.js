/**
 * The tint of a chosen part with more meshes than MAX_TINTED. Up to that many, each mesh
 * gets a translucent copy of its own; past it the tint was drawn on the first 400 only, so
 * choosing a storey of a building lit up part of it. Now every mesh is tinted through one
 * BatchedMesh that follows the meshes as they move and hide, and a part too large for that
 * is shown by a box around it.
 */
import * as THREE from 'three'
import { createPartHighlight, MAX_TINTED } from '../../../src/utils/partHighlight.js'

const box = new THREE.BoxGeometry(1, 1, 1)
const quad = new THREE.PlaneGeometry(1, 1).toNonIndexed()

/**
 * @param {number} count - How many meshes
 * @param {THREE.BufferGeometry[]} [shapes] - The geometries they take turns with
 * @return {{scene: THREE.Scene, meshes: THREE.Mesh[]}} A scene with a row of meshes in it
 */
function row(count, shapes = [box, quad]) {
	const scene = new THREE.Scene()
	const model = new THREE.Group()
	scene.add(model)
	const meshes = []
	for (let i = 0; i < count; i++) {
		const mesh = new THREE.Mesh(shapes[i % shapes.length], new THREE.MeshStandardMaterial())
		mesh.position.x = i * 2
		model.add(mesh)
		meshes.push(mesh)
	}
	scene.updateMatrixWorld(true)
	return { scene, meshes }
}

const tintOf = (scene) => scene.children.find((child) => child.name === 'parts-highlight')
const batchOf = (scene) => tintOf(scene)?.children.find((child) => child.isBatchedMesh)

test('up to the limit, each mesh has a tint of its own', () => {
	const { scene, meshes } = row(MAX_TINTED)
	const highlight = createPartHighlight(scene)

	expect(highlight.show(meshes)).toBe(MAX_TINTED)
	expect(tintOf(scene).children).toHaveLength(MAX_TINTED)
	expect(batchOf(scene)).toBeUndefined()
})

test('past it, every mesh is tinted, in one batch that holds each shape once', () => {
	const { scene, meshes } = row(MAX_TINTED + 100)
	const highlight = createPartHighlight(scene)

	expect(highlight.show(meshes)).toBe(MAX_TINTED + 100)
	expect(tintOf(scene).children).toHaveLength(1)
	const batch = batchOf(scene)
	expect(batch.userData.tdvHelper).toBe(true)
	expect(batch.instanceCount).toBe(MAX_TINTED + 100)
	const shapes = new Set(meshes.map((_, i) => batch.getGeometryIdAt(i)))
	expect(shapes.size).toBe(2)
	expect(batch.getMatrixAt(7, new THREE.Matrix4()).equals(meshes[7].matrixWorld)).toBe(true)
	// The batch is never picked
	const hits = []
	batch.raycast(new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1)), hits)
	expect(hits).toEqual([])
})

test('the batch follows a mesh that moves, as Exploded view moves it', () => {
	const { scene, meshes } = row(MAX_TINTED + 1)
	const highlight = createPartHighlight(scene)
	highlight.show(meshes)
	const batch = batchOf(scene)

	meshes[3].position.y = 10
	scene.updateMatrixWorld(true)
	batch.onBeforeRender({}, scene, new THREE.PerspectiveCamera(), batch.geometry, batch.material)

	expect(batch.getMatrixAt(3, new THREE.Matrix4()).equals(meshes[3].matrixWorld)).toBe(true)
})

test('a mesh hidden is not tinted, and is again when shown', () => {
	const { scene, meshes } = row(MAX_TINTED + 1)
	meshes[5].visible = false
	const highlight = createPartHighlight(scene)
	highlight.show(meshes)
	const batch = batchOf(scene)
	expect(batch.getVisibleAt(5)).toBe(false)

	meshes[5].visible = true
	meshes[6].parent.visible = false
	highlight.refresh()
	expect(batch.getVisibleAt(5)).toBe(false)
	meshes[6].parent.visible = true
	highlight.refresh()
	expect(batch.getVisibleAt(5)).toBe(true)
})

test('shapes stored differently go in one batch: indexed or not, and quantized', () => {
	const quantized = new THREE.BufferGeometry()
	quantized.setAttribute('position', new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true))
	const interleaved = new THREE.BufferGeometry()
	const buffer = new THREE.InterleavedBuffer(new Float32Array([0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1]), 6)
	interleaved.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0))
	interleaved.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3))
	const { scene, meshes } = row(MAX_TINTED + 4, [box, quad, quantized, interleaved])
	const highlight = createPartHighlight(scene)

	expect(highlight.show(meshes)).toBe(MAX_TINTED + 4)
	expect(batchOf(scene).instanceCount).toBe(MAX_TINTED + 4)
})

test('a part too large to batch is shown by a box around what is drawn of it', () => {
	const { scene, meshes } = row(MAX_TINTED + 10)
	meshes[MAX_TINTED + 9].visible = false
	const highlight = createPartHighlight(scene, { maxBatchedBytes: 100 })

	expect(highlight.show(meshes)).toBe(MAX_TINTED + 10)
	expect(batchOf(scene)).toBeUndefined()
	const outline = tintOf(scene).children[0]
	expect(outline.name).toBe('parts-highlight-box')
	expect(outline.userData.tdvHelper).toBe(true)
	expect(outline.box.min.x).toBeCloseTo(-0.5)
	expect(outline.box.max.x).toBeCloseTo((MAX_TINTED + 8) * 2 + 0.5)

	meshes[MAX_TINTED + 9].visible = true
	highlight.refresh()
	expect(outline.box.max.x).toBeCloseTo((MAX_TINTED + 9) * 2 + 0.5)
})

test('the budget counts the triangles a batch copies as well as the points', () => {
	// 30 points (360 bytes) and 42 corners (168 bytes): the points alone fit in 500
	const { scene, meshes } = row(MAX_TINTED + 1)
	const highlight = createPartHighlight(scene, { maxBatchedBytes: 500 })

	highlight.show(meshes)
	expect(batchOf(scene)).toBeUndefined()
	expect(tintOf(scene).children[0].name).toBe('parts-highlight-box')
})

test('the box is not drawn while nothing of the part is', () => {
	const { scene, meshes } = row(MAX_TINTED + 1)
	meshes.forEach((mesh) => { mesh.visible = false })
	const highlight = createPartHighlight(scene, { maxBatchedBytes: 100 })
	highlight.show(meshes)
	const outline = tintOf(scene).children[0]
	expect(outline.visible).toBe(false)

	meshes[0].visible = true
	highlight.refresh()
	expect(outline.visible).toBe(true)
	meshes[0].visible = false
	highlight.refresh()
	expect(outline.visible).toBe(false)
})

test('a shape whose points are not three numbers each still goes in the batch', () => {
	const flat = new THREE.BufferGeometry()
	flat.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2))
	const { scene, meshes } = row(MAX_TINTED + 3, [box, quad, flat])
	const highlight = createPartHighlight(scene)

	expect(highlight.show(meshes)).toBe(MAX_TINTED + 3)
	expect(batchOf(scene).instanceCount).toBe(MAX_TINTED + 3)
})

test('a batch that cannot be built is a box, not a broken choice', () => {
	const { scene, meshes } = row(MAX_TINTED + 1)
	const broken = jest.spyOn(THREE.BatchedMesh.prototype, 'addInstance').mockImplementation(() => {
		throw new Error('THREE.BatchedMesh: Maximum item count reached.')
	})
	const freed = jest.spyOn(THREE.BatchedMesh.prototype, 'dispose')
	const highlight = createPartHighlight(scene)

	try {
		expect(highlight.show(meshes)).toBe(MAX_TINTED + 1)
	} finally {
		broken.mockRestore()
	}
	expect(tintOf(scene).children.map((child) => child.name)).toEqual(['parts-highlight-box'])
	expect(freed).toHaveBeenCalledTimes(1)
	freed.mockRestore()
})

test('the batch\'s copy of the shapes is freed when the tint goes', () => {
	const { scene, meshes } = row(MAX_TINTED + 1)
	const highlight = createPartHighlight(scene)
	highlight.show(meshes)
	const batch = batchOf(scene)
	const freed = jest.spyOn(batch, 'dispose')

	highlight.show(meshes.slice(0, 2))
	expect(freed).toHaveBeenCalledTimes(1)
	expect(tintOf(scene).children).toHaveLength(2)
	highlight.clear()
	expect(tintOf(scene)).toBeUndefined()
})

test('skinned and instanced meshes are still left untinted', () => {
	const { scene, meshes } = row(MAX_TINTED + 1)
	const instanced = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 2)
	scene.add(instanced)
	const highlight = createPartHighlight(scene)

	expect(highlight.show([...meshes, instanced])).toBe(MAX_TINTED + 1)
	expect(batchOf(scene).instanceCount).toBe(MAX_TINTED + 1)
})
