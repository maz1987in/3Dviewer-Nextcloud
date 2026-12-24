/**
 * Print check draws on top of a model with overlay meshes in the scene, never under the
 * model: exports read the model, thumbnails render the model in a scene of their own, and
 * render modes swap the model's materials, so none of them can see an overlay.
 */
import * as THREE from 'three'
import { compileQuietly, createSurfaceOverlay, createOverlaySet } from '../../../src/printCheck/surfaceOverlay.js'

function model() {
	const root = new THREE.Group()
	const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())
	const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())
	b.position.x = 3
	const points = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)))
	root.add(a, b, points)
	const scene = new THREE.Scene()
	scene.add(root)
	return { scene, root, a, b }
}

test('overlay is not under the model root, follows its matrixWorld and leaves the source geometry usable after dispose', () => {
	const { scene, root, a } = model()
	const material = new THREE.MeshBasicMaterial()
	const overlay = createSurfaceOverlay(scene, a, material)

	expect(overlay.object.parent).toBe(scene)
	let underRoot = false
	root.traverse((child) => { if (child === overlay.object) underRoot = true })
	expect(underRoot).toBe(false)
	expect(overlay.object.userData.viewerOverlay).toBe(true)
	expect(overlay.object.geometry.attributes.position).toBe(a.geometry.attributes.position)
	expect(overlay.object.geometry.index).toBe(a.geometry.index)

	root.position.set(5, 6, 7)
	root.rotation.y = 1
	root.updateMatrixWorld(true)
	overlay.sync()
	expect(overlay.object.matrixWorld.equals(a.matrixWorld)).toBe(true)

	overlay.dispose()
	expect(overlay.object.parent).toBeNull()
	expect(a.geometry.attributes.position.array.length).toBeGreaterThan(0)
	expect(scene.children).toEqual([root])
})

test('extra attributes go on the overlay, not on the model', () => {
	const { scene, a } = model()
	const thickness = new THREE.Float32BufferAttribute(new Float32Array(a.geometry.attributes.position.count), 1)
	const overlay = createSurfaceOverlay(scene, a, new THREE.MeshBasicMaterial(), { thickness })
	expect(overlay.object.geometry.attributes.thickness).toBe(thickness)
	expect(a.geometry.attributes.thickness).toBeUndefined()
})

test('the overlay is hidden while its mesh is', () => {
	const { scene, root, a } = model()
	const overlay = createSurfaceOverlay(scene, a, new THREE.MeshBasicMaterial())
	root.visible = false
	overlay.sync()
	expect(overlay.object.visible).toBe(false)
	root.visible = true
	overlay.sync()
	expect(overlay.object.visible).toBe(true)
})

test('a set covers every mesh under the model and skips points and lines', () => {
	const { scene, root } = model()
	const makeMaterial = jest.fn(() => new THREE.MeshBasicMaterial())
	const set = createOverlaySet(scene, root, makeMaterial)
	expect(set.overlays).toHaveLength(2)
	expect(makeMaterial).toHaveBeenCalledTimes(2)
	set.dispose()
	expect(scene.children).toEqual([root])
})

test('overlay copies the source\'s clipping planes', () => {
	const { scene, a } = model()
	const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
	a.material.clippingPlanes = [plane]
	const material = new THREE.MeshBasicMaterial()
	createSurfaceOverlay(scene, a, material)
	expect(material.clippingPlanes).toEqual([plane])
})

test('dispose lets go of the model\'s buffers and frees only its own', () => {
	const { scene, a } = model()
	const thickness = new THREE.Float32BufferAttribute(new Float32Array(a.geometry.attributes.position.count), 1)
	const overlay = createSurfaceOverlay(scene, a, new THREE.MeshBasicMaterial(), { thickness })
	// The renderer frees the GPU buffer of every attribute still on a geometry when it is disposed
	let atDispose = null
	overlay.object.geometry.addEventListener('dispose', ({ target }) => {
		atDispose = { attributes: Object.values(target.attributes), index: target.index }
	})
	overlay.dispose()
	const shared = [a.geometry.attributes.position, a.geometry.attributes.normal]
	expect(atDispose.attributes.some((attribute) => shared.includes(attribute))).toBe(false)
	expect(atDispose.index).toBeNull()
	expect(atDispose.attributes).toContain(thickness)
})

test('the overlay takes its part\'s matrix as it is drawn, so it never lags a frame behind a drag', () => {
	const { scene, root, a } = model()
	const overlay = createSurfaceOverlay(scene, a, new THREE.MeshBasicMaterial())
	// The renderer updates world matrices, then draws: the gizmo moved the model in between frames
	root.position.set(4, 0, 0)
	root.updateMatrixWorld(true)
	overlay.object.onBeforeRender()
	expect(overlay.object.matrixWorld.equals(a.matrixWorld)).toBe(true)
})

describe('compiling overlays before they are drawn', () => {
	const material = new THREE.ShaderMaterial({ vertexShader: 'void main() {}', fragmentShader: 'void main() {}' })
	const mesh = (withNormals) => {
		const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
		if (withNormals) {
			geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
		}
		return new THREE.Mesh(geometry, material)
	}
	const compiled = async (objects) => {
		const renderer = { compile: jest.fn(), extensions: { has: () => false } }
		jest.useFakeTimers()
		const done = compileQuietly(renderer, new THREE.PerspectiveCamera(), new THREE.Scene(), objects)
		jest.runAllTimers()
		await done
		jest.useRealTimers()
		return renderer.compile.mock.calls.map(([object]) => object)
	}

	it('compiles a shader once for overlays that differ only in what they cover', async () => {
		const parts = [mesh(true), mesh(true), mesh(true)]
		expect(await compiled(parts)).toEqual([parts[0]])
	})

	it('compiles the shading of a mesh with normals apart from the bed, which has none', async () => {
		// The bed and the build box share the shading's material, but not its shader: three.js
		// writes HAS_NORMAL into the one for geometry with normals
		const bed = mesh(false)
		const part = mesh(true)
		expect(await compiled([bed, part, mesh(true)])).toEqual([bed, part])
	})
})

test('a part drawn many times is covered at each of its places, with one material', () => {
	const scene = new THREE.Scene()
	const root = new THREE.Group()
	const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 3)
	;[0, 5, 9].forEach((x, i) => copies.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)))
	copies.position.y = 2
	root.add(copies)
	scene.add(root)
	root.updateMatrixWorld(true)
	const attributesFor = jest.fn((mesh, copy) => ({ which: new THREE.Float32BufferAttribute(new Float32Array(24).fill(copy), 1) }))

	const set = createOverlaySet(scene, root, () => new THREE.MeshBasicMaterial(), attributesFor)
	root.position.z = 1
	root.updateMatrixWorld(true)
	set.sync()

	expect(set.overlays.map(({ object }) => new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).toArray())).toEqual([[0, 2, 1], [5, 2, 1], [9, 2, 1]])
	expect(new Set(set.overlays.map(({ object }) => object.material)).size).toBe(1)
	expect(set.overlays.map(({ object }) => object.geometry.attributes.which.array[0])).toEqual([0, 1, 2])
	set.dispose()
	expect(scene.children).toEqual([root])
})

test('a part moved by a morph target is covered where it is drawn, and what that took is freed', () => {
	const { scene, a } = model()
	const long = a.geometry.attributes.position.clone()
	long.array.forEach((value, i) => { long.array[i] = i % 3 === 0 ? value * 3 : value })
	a.geometry.morphAttributes.position = [long]
	a.updateMorphTargets()
	a.morphTargetInfluences[0] = 1

	const { object, dispose } = createSurfaceOverlay(scene, a, new THREE.MeshBasicMaterial())
	const freed = []
	object.geometry.addEventListener('dispose', () => freed.push(...Object.values(object.geometry.attributes)))

	const { position } = object.geometry.attributes
	object.geometry.computeBoundingBox()
	expect(object.geometry.boundingBox.max.x).toBeCloseTo(1.5, 6)
	dispose()
	// three.js frees the GPU buffers of the attributes still on a geometry as it is disposed
	expect(freed).toContain(position)
	expect(a.geometry.attributes.position.count).toBe(24)
})
