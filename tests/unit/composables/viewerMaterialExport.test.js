/**
 * @jest-environment node
 *
 * A GLB is the model, not the way the viewer is showing it. Wireframe, a cross-
 * section's double-sided faces and G-code's single colour are set on the model's own
 * materials while they show (viewerMaterialProps.js). STL, OBJ and PLY are written inside
 * `withExportState`, which puts the own values back; a GLB is written asynchronously,
 * so it used to carry the viewer's values: a GLB of lines with
 * Wireframe on. (The node environment, because fflate cannot read a jsdom Uint8Array.)
 */
import * as THREE from 'three'
import { strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { useExport } from '../../../src/composables/useExport.js'
import { setForViewer, setViewerWireframe } from '../../../src/utils/viewerMaterialProps.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// GLTFExporter reads its Blob back with a FileReader, which Node does not have
beforeAll(() => {
	global.FileReader = class {
		readAsArrayBuffer(blob) {
			blob.arrayBuffer().then((buffer) => {
				this.result = buffer
				this.onloadend?.()
			})
		}
	}
})
afterAll(() => {
	delete global.FileReader
})

jest.setTimeout(20000)

const TRIANGLES = 4

/** Two boxes sharing one blue material */
function model() {
	const material = new THREE.MeshStandardMaterial({ color: 0x0000ff })
	const root = new THREE.Group()
	root.add(new THREE.Mesh(new THREE.BoxGeometry(), material), new THREE.Mesh(new THREE.BoxGeometry(), material))
	root.children[1].position.x = 2
	new THREE.Scene().add(root)
	return { root, material }
}

/**
 * @param {string} writer - useExport's method
 * @param {THREE.Object3D} root - The model
 * @return {Promise<Uint8Array>} The file
 */
async function write(writer, root) {
	let file = null
	await useExport()[writer](root, 'model', { paced: false, onFile: async (blob) => { file = new Uint8Array(await blob.arrayBuffer()) } })
	return file
}

/** The JSON chunk of a GLB */
function glbJson(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset)
	return JSON.parse(strFromU8(bytes.subarray(20, 20 + view.getUint32(12, true))))
}

describe('a GLB', () => {
	it('is written with surfaces while Wireframe is on, which stays on in the viewer', async () => {
		const { root, material } = model()
		setViewerWireframe(root, true)

		const json = glbJson(await write('exportAsGLB', root))

		expect(json.meshes.flatMap((mesh) => mesh.primitives.map((primitive) => primitive.mode ?? TRIANGLES))).toEqual([TRIANGLES, TRIANGLES])
		expect(material.wireframe).toBe(true)
	})

	it('keeps single-sided faces while a cross-section shows both sides', async () => {
		const { root, material } = model()
		setForViewer(material, 'side', THREE.DoubleSide)

		const json = glbJson(await write('exportAsGLB', root))

		expect(json.materials.map((written) => written.doubleSided ?? false)).toEqual([false])
		expect(material.side).toBe(THREE.DoubleSide)
	})
})

describe('a GLB of G-code', () => {
	it('keeps the toolpath\'s own colours while the viewer shows it in a single colour', async () => {
		const material = new THREE.LineBasicMaterial({ vertexColors: true })
		const geometry = new THREE.BufferGeometry()
		geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3))
		geometry.setAttribute('color', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 3))
		const root = new THREE.Group()
		root.add(new THREE.LineSegments(geometry, material))
		new THREE.Scene().add(root)
		// As gcodeColorScheme.js shows a single colour
		setForViewer(material, 'color', new THREE.Color(0xff0000))
		setForViewer(material, 'vertexColors', false)

		const json = glbJson(await write('exportAsGLB', root))

		expect(json.materials[0].pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1]).toEqual([1, 1, 1, 1])
		expect(json.meshes[0].primitives[0].attributes.COLOR_0).toBeDefined()
		expect(material.color.getHex()).toBe(0xff0000)
	})
})

/**
 * The size of a GLB's model in metres, as a glTF reader places it: each mesh's positions
 * through the matrices of the nodes above it.
 *
 * @param {object} json - The GLB's JSON chunk
 * @return {THREE.Vector3} Its size
 */
function glbSize(json) {
	const box = new THREE.Box3()
	const visit = (index, parentMatrix) => {
		const node = json.nodes[index]
		const local = new THREE.Matrix4()
		if (node.matrix) {
			local.fromArray(node.matrix)
		} else {
			local.compose(
				new THREE.Vector3(...(node.translation ?? [0, 0, 0])),
				new THREE.Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
				new THREE.Vector3(...(node.scale ?? [1, 1, 1])),
			)
		}
		const matrix = parentMatrix.clone().multiply(local)
		if (node.mesh !== undefined) {
			for (const primitive of json.meshes[node.mesh].primitives) {
				const accessor = json.accessors[primitive.attributes.POSITION]
				box.union(new THREE.Box3(new THREE.Vector3(...accessor.min), new THREE.Vector3(...accessor.max)).applyMatrix4(matrix))
			}
		}
		for (const child of node.children ?? []) {
			visit(child, matrix)
		}
	}
	for (const index of json.scenes[json.scene ?? 0].nodes) {
		visit(index, new THREE.Matrix4())
	}
	return box.getSize(new THREE.Vector3())
}

describe('a GLB of a model in millimetres', () => {
	/** A 20 mm cube, as an STL opens: one scene unit a millimetre */
	function cube() {
		const root = new THREE.Group()
		root.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshStandardMaterial()))
		root.children[0].position.set(5, 0, 0)
		new THREE.Scene().add(root)
		return root
	}

	async function writeGlb(root, options) {
		let file = null
		await useExport().exportAsGLB(root, 'model', { paced: false, onFile: async (blob) => { file = new Uint8Array(await blob.arrayBuffer()) }, ...options })
		return glbJson(file)
	}

	it('is written in metres, as glTF is: a 20 mm cube 0.02 across', async () => {
		const root = cube()

		const size = glbSize(await writeGlb(root, { millimetresPerUnit: 1 }))

		expect(size.x).toBeCloseTo(0.02, 6)
		expect(size.y).toBeCloseTo(0.02, 6)
		expect(size.z).toBeCloseTo(0.02, 6)
		// The model in the viewer is left as it was
		expect(root.parent.type).toBe('Scene')
		expect(root.scale.x).toBe(1)
	})

	it('of a model already in metres, as a glTF opens, is written as it is', async () => {
		const json = await writeGlb(cube(), { millimetresPerUnit: 1000 })

		expect(glbSize(json).x).toBeCloseTo(20, 6)
		expect(json.nodes.some((node) => node.name === 'Model')).toBe(false)
	})
})
