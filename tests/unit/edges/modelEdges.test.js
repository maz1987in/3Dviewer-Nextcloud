/**
 * The edges drawn over a model: on each mesh wherever a tool moves it, gone with it when it
 * is hidden, and never part of the model, which exports, statistics and picking read.
 */
import * as THREE from 'three'
import { createEdgesWorker } from '../../../src/edges/createEdgesWorker.js'
import { featureEdges } from '../../../src/edges/featureEdges.js'
import { LIGHT_EDGE_LIMITS } from '../../../src/edges/limits.js'
import { drawModelEdges } from '../../../src/edges/modelEdges.js'
import { rememberFaces } from '../../../src/loaders/brepFaces.js'
import { NOT_DRAWN_LAYER } from '../../../src/utils/partsTree.js'

jest.mock('../../../src/edges/createEdgesWorker.js', () => ({ createEdgesWorker: jest.fn() }))

/** A worker that does what edges.worker.js does, a moment later */
function fakeWorker(answer = (message) => ({ lines: featureEdges(message) })) {
	const worker = {
		asked: [],
		terminated: false,
		postMessage(message, transfer) {
			worker.asked.push({ message, transfer })
			setTimeout(() => worker.terminated || worker.onmessage({ data: answer(message) }), 0)
		},
		terminate() { worker.terminated = true },
	}
	createEdgesWorker.mockReturnValue(worker)
	return worker
}

const material = (options) => new THREE.MeshStandardMaterial({ color: 0xcccccc, ...options })
const cube = () => new THREE.BoxGeometry(1, 1, 1)
function sceneOf(...objects) {
	const scene = new THREE.Scene()
	const root = new THREE.Group()
	root.add(...objects)
	scene.add(root)
	return { scene, root }
}
const edgesIn = (scene) => scene.children.find((child) => child.name === 'model-edges')
const linesIn = (scene) => edgesIn(scene)?.children ?? []
/** Draw them, and what a frame does before it is drawn */
async function draw({ scene, root }, options = {}) {
	const controller = new AbortController()
	const drawn = await drawModelEdges(scene, root, { signal: controller.signal, ...options })
	scene.updateMatrixWorld()
	return { drawn, controller }
}

beforeEach(() => {
	jest.clearAllMocks()
	window.requestIdleCallback = (callback) => setTimeout(callback, 0)
})
afterAll(() => { delete window.requestIdleCallback })

test('every mesh has its lines, outside the model', async () => {
	const shown = sceneOf(new THREE.Mesh(cube(), material()), new THREE.Mesh(cube(), material()))
	const before = shown.root.toJSON()

	expect((await draw(shown)).drawn).toBe(true)

	expect(linesIn(shown.scene).map((line) => line.geometry.index.count)).toEqual([24, 24])
	expect(JSON.stringify(shown.root.toJSON())).toBe(JSON.stringify(before))
	expect(edgesIn(shown.scene).userData.tdvHelper).toBe(true)
	// Nor is a line what a click or a measurement finds
	const ray = new THREE.Raycaster(new THREE.Vector3(0.5, 0.5, 5), new THREE.Vector3(0, 0, -1))
	expect(ray.intersectObject(edgesIn(shown.scene), true)).toEqual([])
})

test('the lines are on the mesh wherever it is moved, with nothing copied', async () => {
	const mesh = new THREE.Mesh(cube(), material())
	const shown = sceneOf(mesh)
	await draw(shown)
	const [line] = linesIn(shown.scene)
	expect(line.geometry.attributes.position).toBe(mesh.geometry.attributes.position)

	// As the exploded view, the gizmo and laying it on a face do
	mesh.position.set(5, 0, 0)
	shown.root.rotation.x = Math.PI / 2
	shown.scene.updateMatrixWorld()

	expect(line.matrixWorld.elements).toEqual(mesh.matrixWorld.elements)
	expect(line.matrixWorld.elements[12]).toBe(5)
})

test('a part hidden, or alone among the hidden, has its lines hidden with it', async () => {
	const mesh = new THREE.Mesh(cube(), material())
	const group = new THREE.Group()
	group.add(mesh)
	const shown = sceneOf(group, new THREE.Mesh(cube(), material()))
	await draw(shown)
	const visible = () => {
		shown.scene.updateMatrixWorld()
		return linesIn(shown.scene).map((line) => line.visible)
	}
	expect(visible()).toEqual([true, true])
	group.visible = false
	expect(visible()).toEqual([false, true])
	shown.root.visible = false
	expect(visible()).toEqual([false, false])
	shown.root.visible = group.visible = true
	expect(visible()).toEqual([true, true])
})

test('a part whose own surface is not drawn has no lines, while a part inside it has', async () => {
	const housing = new THREE.Mesh(cube(), material())
	const bolt = new THREE.Mesh(cube(), material())
	housing.add(bolt)
	const shown = sceneOf(housing)
	await draw(shown)
	const camera = new THREE.PerspectiveCamera()
	const seen = () => linesIn(shown.scene).map((line) => line.visible && line.layers.test(camera.layers))
	expect(seen()).toEqual([true, true])
	// As isolating the bolt does
	housing.layers.set(NOT_DRAWN_LAYER)
	expect(seen()).toEqual([false, true])
	housing.layers.mask = 1
	expect(seen()).toEqual([true, true])
})

test('a dark part has light lines, and one drawn over in another shading follows that', async () => {
	const mesh = new THREE.Mesh(cube(), material({ color: 0x050505 }))
	const shown = sceneOf(mesh)
	await draw(shown)
	const luminance = () => {
		shown.scene.updateMatrixWorld()
		return linesIn(shown.scene)[0].material.color.r
	}
	expect(luminance()).toBeGreaterThan(0.3)
	mesh.material = [material()]
	expect(luminance()).toBeLessThan(0.05)
	// X-ray lets the background through
	mesh.material = material({ transparent: true, opacity: 0.1 })
	shown.scene.background = new THREE.Color(0x111111)
	expect(luminance()).toBeGreaterThan(0.3)
	shown.scene.background = new THREE.Color(0xf5f5f5)
	expect(luminance()).toBeLessThan(0.05)
})

describe('the lines stand out from the part as it is lit', () => {
	/** Whether a part's lines are light, as they are drawn in this scene now */
	const lightLines = (shown) => {
		shown.scene.updateMatrixWorld()
		return linesIn(shown.scene)[0].material.color.r > 0.3
	}
	const grey = () => material({ color: 0x888888 })

	test('light ones on a grey part in little light, and dark ones once there is more', async () => {
		const mesh = new THREE.Mesh(cube(), grey())
		const shown = sceneOf(mesh)
		const main = new THREE.DirectionalLight(0xffffff, 1)
		shown.scene.add(new THREE.AmbientLight(0x404040, 2), main)
		await draw(shown)
		expect(lightLines(shown)).toBe(true)
		main.intensity = Math.PI
		expect(lightLines(shown)).toBe(false)
		main.visible = false
		expect(lightLines(shown)).toBe(true)
	})

	test('a shading that needs no light is taken as bright as its colour', async () => {
		const mesh = new THREE.Mesh(cube(), new THREE.MeshMatcapMaterial({ color: 0x888888 }))
		const shown = sceneOf(mesh)
		shown.scene.add(new THREE.AmbientLight(0x404040, 2))
		await draw(shown)
		expect(lightLines(shown)).toBe(false)
		mesh.material = new THREE.MeshNormalMaterial()
		expect(lightLines(shown)).toBe(false)
		mesh.material = grey()
		expect(lightLines(shown)).toBe(true)
	})

	test('a part of several colours goes by the one most of it has', async () => {
		const [black, white] = [material({ color: 0 }), material({ color: 0xffffff })]
		const painted = (materials) => {
			const shape = cube()
			shape.clearGroups()
			shape.addGroup(0, 6, 0)
			shape.addGroup(6, 30, 1)
			return new THREE.Mesh(shape, materials)
		}
		const mostlyWhite = sceneOf(painted([black, white]))
		await draw(mostlyWhite)
		expect(lightLines(mostlyWhite)).toBe(false)
		const mostlyBlack = sceneOf(painted([white, black]))
		await draw(mostlyBlack)
		expect(lightLines(mostlyBlack)).toBe(true)
	})
})

test('a posed mesh, one with morph targets and one drawn many times keep their lines on them', async () => {
	const skinned = new THREE.SkinnedMesh(cube(), material())
	const count = skinned.geometry.attributes.position.count
	skinned.geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4))
	skinned.geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(count * 4).fill(0.25), 4))
	const bone = new THREE.Bone()
	skinned.add(bone)
	skinned.bind(new THREE.Skeleton([bone]))
	const morphed = cube()
	morphed.morphAttributes.position = [morphed.attributes.position.clone()]
	const morph = new THREE.Mesh(morphed, material())
	const copies = new THREE.InstancedMesh(cube(), material(), 7)
	const shown = sceneOf(skinned, morph, copies)

	await draw(shown)

	const [posed, bent, many] = linesIn(shown.scene)
	expect(posed.skeleton).toBe(skinned.skeleton)
	expect(posed.geometry.attributes.skinWeight).toBe(skinned.geometry.attributes.skinWeight)
	expect(bent.morphTargetInfluences).toBe(morph.morphTargetInfluences)
	expect(many.instanceMatrix).toBe(copies.instanceMatrix)
	expect(many.count).toBe(7)
	expect([posed, bent, many].some((line) => line.frustumCulled)).toBe(false)
})

test('a CAD part is outlined by the faces its file names', async () => {
	const cylinder = new THREE.CylinderGeometry(1, 1, 2, 24)
	// Side, top and bottom, as three.js lays the vertices out
	rememberFaces(cylinder, Uint32Array.from({ length: cylinder.attributes.position.count }, () => 1))
	const shown = sceneOf(new THREE.Mesh(cylinder, material()))
	await draw(shown)
	expect(linesIn(shown.scene)).toHaveLength(0)
})

test('text and hatches of a drawing, tools and a splat\'s stand-in are left alone', async () => {
	const marked = (data) => {
		const mesh = new THREE.Mesh(cube(), material())
		Object.assign(mesh.userData, data)
		return mesh
	}
	const shown = sceneOf(marked({ tdvDrafting: true }), marked({ tdvHelper: true }), marked({ tdvBoundsProxy: true }),
		new THREE.Points(cube(), new THREE.PointsMaterial()))
	expect((await draw(shown)).drawn).toBe(false)
	expect(edgesIn(shown.scene)).toBeUndefined()
})

test('a model past the limit gets none', async () => {
	const shown = sceneOf(new THREE.Mesh(cube(), material()), new THREE.Mesh(cube(), material()))
	expect((await draw(shown, { limits: { triangles: 23, meshes: 9 } })).drawn).toBe(false)
	expect((await draw(shown, { limits: { triangles: 24, meshes: 1 } })).drawn).toBe(false)
	expect(edgesIn(shown.scene)).toBeUndefined()
	expect((await draw(shown, { limits: { triangles: 24, meshes: 2 } })).drawn).toBe(true)
})

test('an assembly of many parts gets them in the full viewer, and not on what is often a phone', async () => {
	const shape = cube()
	const parts = Array.from({ length: 600 }, () => new THREE.Mesh(shape, material()))
	const shown = sceneOf(...parts)
	expect((await draw(shown, { limits: LIGHT_EDGE_LIMITS })).drawn).toBe(false)
	expect((await draw(shown)).drawn).toBe(true)
})

test('taken away, nothing is left, and the model keeps its vertices on the graphics card', async () => {
	const shape = cube()
	const shown = sceneOf(new THREE.Mesh(shape, material()))
	const { controller } = await draw(shown)
	const [line] = linesIn(shown.scene)
	const attached = []
	line.geometry.addEventListener('dispose', () => attached.push(...Object.keys(line.geometry.attributes)))
	const disposed = jest.fn()
	shape.addEventListener('dispose', disposed)

	controller.abort()

	expect(edgesIn(shown.scene)).toBeUndefined()
	expect(attached).toEqual([])
	expect(disposed).not.toHaveBeenCalled()
	// Drawn again, they are not worked out again
	window.requestIdleCallback = () => { throw new Error('asked for time') }
	expect((await draw(shown)).drawn).toBe(true)
	expect(linesIn(shown.scene)).toHaveLength(1)
})

describe('a large model', () => {
	const large = () => new THREE.PlaneGeometry(1, 1, 120, 120)

	test('is worked out in a worker, on copies, and a shape several meshes share once', async () => {
		const worker = fakeWorker()
		const shape = large()
		const shown = sceneOf(new THREE.Mesh(shape, material()), new THREE.Mesh(shape, material()))
		await draw(shown)
		expect(worker.asked).toHaveLength(1)
		expect(worker.asked[0].message.positions.buffer).not.toBe(shape.attributes.position.array.buffer)
		expect(worker.asked[0].transfer).toContain(worker.asked[0].message.positions.buffer)
		expect(worker.terminated).toBe(true)
		expect(linesIn(shown.scene).map((line) => line.geometry.index.count)).toEqual([960, 960])
	})

	test('is worked out on the page where the worker fails', async () => {
		const worker = fakeWorker(() => ({ message: 'out of memory' }))
		const shown = sceneOf(new THREE.Mesh(large(), material()))
		expect((await draw(shown)).drawn).toBe(true)
		expect(worker.terminated).toBe(true)
		expect(linesIn(shown.scene)[0].geometry.index.count).toBe(960)
	})

	test('closed meanwhile, its worker ends and nothing is drawn', async () => {
		const worker = fakeWorker()
		const shown = sceneOf(new THREE.Mesh(large(), material()))
		const controller = new AbortController()
		const drawing = drawModelEdges(shown.scene, shown.root, { signal: controller.signal })
		await new Promise((resolve) => { setTimeout(resolve, 0) })
		controller.abort()
		expect(await drawing).toBe(false)
		expect(createEdgesWorker.mock.calls.length === 0 || worker.terminated).toBe(true)
		expect(edgesIn(shown.scene)).toBeUndefined()
	})
})

test('vertices packed into whole numbers, or among others, are read as they are', async () => {
	const shape = cube()
	const packed = new THREE.InterleavedBuffer(new Float32Array(24 * 6), 6)
	const position = new THREE.InterleavedBufferAttribute(packed, 3, 3)
	for (let i = 0; i < 24; i++) {
		position.setXYZ(i, shape.attributes.position.getX(i), shape.attributes.position.getY(i), shape.attributes.position.getZ(i))
	}
	shape.setAttribute('position', position)
	const shown = sceneOf(new THREE.Mesh(shape, material()))
	await draw(shown)
	expect(linesIn(shown.scene)[0].geometry.index.count).toBe(24)
})
