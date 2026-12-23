/**
 * @jest-environment node
 *
 * An export holds what the viewer draws, with three's real exporters: a rigged model at its
 * size and in its pose, a mirrored part with its faces pointing out, and every copy of a
 * part a glTF draws many times.
 */
import * as THREE from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { useExport } from '../../../src/composables/useExport.js'
import { parseInMillimetres } from '../../../src/utils/slicerExport.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/**
 * A box 0.5 × 1.8 × 0.3 m drawn by two bones, the upper one from half its height
 *
 * @param {object} [options] - Options
 * @param {number} [options.bend] - The upper bone's turn about z, in radians
 * @param {string} [options.scaled] - 'armature': drawn in centimetres under a node of 0.01;
 *   'skeleton': in centimetres, the 0.01 only above the bones
 * @return {{root: THREE.Group, mesh: THREE.SkinnedMesh}} The model and its mesh
 */
function riggedBox({ bend = 0, scaled = '' } = {}) {
	const unit = scaled ? 100 : 1
	const geometry = new THREE.BoxGeometry(0.5 * unit, 1.8 * unit, 0.3 * unit, 1, 2, 1).translate(0, 0.9 * unit, 0)
	const position = geometry.attributes.position
	const joints = []
	const weights = []
	for (let i = 0; i < position.count; i++) {
		joints.push(position.getY(i) > 1.2 * unit ? 1 : 0, 0, 0, 0)
		weights.push(1, 0, 0, 0)
	}
	geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4))
	geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4))
	const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial())
	mesh.name = 'body'
	const hip = new THREE.Bone()
	const chest = new THREE.Bone()
	chest.position.y = 0.9 * unit
	hip.add(chest)
	const armature = new THREE.Group()
	armature.add(hip)
	const root = new THREE.Group()
	root.add(armature)
	if (scaled === 'skeleton') {
		root.add(mesh)
	} else {
		armature.add(mesh)
	}
	new THREE.Scene().add(root)
	if (scaled) {
		armature.scale.setScalar(0.01)
	}
	root.updateMatrixWorld(true)
	// As GLTFLoader binds: the inverse bind matrices of the file, an identity bind matrix
	mesh.bind(new THREE.Skeleton([hip, chest], [new THREE.Matrix4(), new THREE.Matrix4().makeTranslation(0, -0.9 * unit, 0)]), new THREE.Matrix4())
	chest.rotation.z = bend
	root.updateMatrixWorld(true)
	return { root, mesh }
}

/**
 * A box 0.01 × 0.02 × 0.03 m under a node that mirrors it, beside its unmirrored twin
 *
 * @param {boolean} indexed - With an index, or three vertices a triangle
 * @return {THREE.Group} The model
 */
function mirroredBox(indexed) {
	const box = new THREE.BoxGeometry(0.01, 0.02, 0.03)
	const mesh = new THREE.Mesh(indexed ? box : box.toNonIndexed(), new THREE.MeshStandardMaterial())
	mesh.position.x = 0.1
	const mirror = new THREE.Group()
	mirror.scale.x = -1
	mirror.add(mesh)
	const root = new THREE.Group()
	root.add(mirror)
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	return root
}

/**
 * Three copies of a 0.01 m box in a row, 0.05 m long in all, the last one mirrored
 *
 * @return {THREE.Group} The model
 */
function copiedBox() {
	const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), new THREE.MeshStandardMaterial(), 3)
	mesh.name = 'bolt'
	for (let i = 0; i < 3; i++) {
		mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 0.02, 0, 0).scale(new THREE.Vector3(i === 2 ? -1 : 1, 1, 1)))
	}
	const root = new THREE.Group()
	root.add(mesh)
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	return root
}

/**
 * Six times the volume a list of triangles encloses, by the way they face
 *
 * @param {number[]} p - xyz per corner
 * @return {number} The signed volume
 */
function volumeOf(p) {
	let six = 0
	for (let i = 0; i < p.length; i += 9) {
		six += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7])
			- p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6])
			+ p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])
	}
	return six / 6
}

const flat = (geometry) => Array.from((geometry.index ? geometry.toNonIndexed() : geometry).attributes.position.array)

/** Each format's file, read back as a list of corners, in the file's own numbers */
const READ = {
	STL: async (blob) => flat(new STLLoader().parse(await blob.arrayBuffer())),
	OBJ: async (blob) => new OBJLoader().parse(await blob.text()).children.flatMap((mesh) => flat(mesh.geometry)),
	PLY: async (blob) => flat(new PLYLoader().parse(await blob.arrayBuffer())),
	'3MF': async (blob) => {
		const xml = strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['3D/3dmodel.model'])
		return xml.split('<object ').slice(1).flatMap((object) => {
			const vertices = [...object.matchAll(/<vertex x="(\S+)" y="(\S+)" z="(\S+)"/g)].map((m) => m.slice(1).map(Number))
			return [...object.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].flatMap((m) => m.slice(1).flatMap((v) => vertices[v]))
		})
	},
}

/**
 * A model as one format holds it
 *
 * @param {string} format - 'STL', 'OBJ', 'PLY' or '3MF'
 * @param {THREE.Object3D} root - The model, in metres
 * @return {Promise<{size: number[], volume: number, triangles: number}>} Along the viewer's
 *   axes, in millimetres
 */
async function written(format, root) {
	let file = null
	const exporter = useExport()
	await exporter[`exportAs${format}`](root, 'model', { millimetresPerUnit: 1000, paced: false, onFile: async (blob) => { file = blob } })
	const corners = await READ[format](file)
	const box = new THREE.Box3().setFromArray(corners)
	const [x, y, z] = box.getSize(new THREE.Vector3()).toArray()
	// An OBJ keeps the model's own axes and unit; the others are millimetres with Z up
	return format === 'OBJ'
		? { size: [x, y, z].map((n) => n * 1000), volume: volumeOf(corners) * 1e9, triangles: corners.length / 9 }
		: { size: [x, z, y], volume: volumeOf(corners), triangles: corners.length / 9 }
}

const expectSize = (size, expected) => size.forEach((n, i) => expect(n).toBeCloseTo(expected[i], 1))

const shownSize = (root) => new THREE.Box3().setFromObject(root, true).getSize(new THREE.Vector3()).toArray().map((n) => n * 1000)

describe.each(['STL', 'OBJ', 'PLY', '3MF'])('Export as %s', (format) => {
	it('writes a rigged model at its size, standing', async () => {
		const { root, mesh } = riggedBox()
		const inverse = mesh.bindMatrixInverse.clone()

		expectSize((await written(format, root)).size, [500, 1800, 300])
		// Left as it was: the next frame is drawn with it
		expect(mesh.bindMatrixInverse.equals(inverse)).toBe(true)
	})

	it.each(['', 'armature', 'skeleton'])('writes a rigged model in the pose it is in (scale: %s)', async (scaled) => {
		const { root } = riggedBox({ bend: Math.PI / 2, scaled })
		const shown = shownSize(root)
		expect(shown[0]).toBeCloseTo(1150, 0)

		expectSize((await written(format, root)).size, shown)
	})

	it('writes a mesh as its morph targets shape it', async () => {
		const geometry = new THREE.BoxGeometry(0.01, 0.02, 0.03)
		const wide = geometry.attributes.position.clone()
		for (let i = 0; i < wide.count; i++) {
			wide.setX(i, wide.getX(i) * 3)
		}
		geometry.morphAttributes.position = [wide]
		const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
		mesh.morphTargetInfluences[0] = 0.5
		const root = new THREE.Group().add(mesh)
		root.updateMatrixWorld(true)

		expectSize((await written(format, root)).size, [20, 20, 30])
	})

	it.each([true, false])('writes a mirrored part with its faces pointing out (indexed: %s)', async (indexed) => {
		const root = mirroredBox(indexed)
		const { geometry } = root.children[0].children[0]
		const index = geometry.index && [...geometry.index.array]

		expect((await written(format, root)).volume).toBeCloseTo(6000, 0)
		expect(geometry.index && [...geometry.index.array]).toEqual(index)
	})

	it('writes every copy of a part drawn many times', async () => {
		const { size, volume, triangles } = await written(format, copiedBox())

		expect(triangles).toBe(36)
		expectSize(size, [50, 10, 10])
		expect(volume).toBeCloseTo(3000, 0)
	})
})

it('writes a mirrored part\'s normals to an OBJ on the side its faces are on', async () => {
	let text = ''
	await useExport().exportAsOBJ(mirroredBox(true), 'model', { paced: false, onFile: async (blob) => { text = await blob.text() } })
	const mesh = new OBJLoader().parse(text).children[0]
	const { position, normal } = mesh.geometry.attributes
	const [a, b, c, n] = [0, 1, 2, 3].map(() => new THREE.Vector3())
	for (let i = 0; i < position.count; i += 3) {
		a.fromBufferAttribute(position, i)
		b.fromBufferAttribute(position, i + 1).sub(a)
		c.fromBufferAttribute(position, i + 2).sub(a)
		n.fromBufferAttribute(normal, i)
		expect(b.cross(c).normalize().dot(n)).toBeCloseTo(1, 3)
	}
})

describe('Send to Slicer', () => {
	it('writes a rigged model at its size, standing', () => {
		const stl = parseInMillimetres(riggedBox().root, 1000, (model) => new STLExporter().parse(model, { binary: true }))
		const size = new THREE.Box3().setFromArray(flat(new STLLoader().parse(stl.buffer))).getSize(new THREE.Vector3())

		expectSize(size.toArray(), [500, 300, 1800])
	})

	it('writes mirrored parts facing out, and every copy', () => {
		const corners = (root) => new OBJLoader().parse(parseInMillimetres(root, 1000, (model) => new OBJExporter().parse(model))).children.flatMap((mesh) => flat(mesh.geometry))

		expect(volumeOf(corners(mirroredBox(true)))).toBeCloseTo(6000, 0)
		expect(volumeOf(corners(copiedBox()))).toBeCloseTo(3000, 0)
	})
})

describe('Export as USDZ', () => {
	/**
	 * The points of every mesh of a USDZ, by its geometry file
	 *
	 * @param {THREE.Object3D} root - The model
	 * @return {Promise<{sizes: number[][], placed: number}>} Each geometry's extents, and how
	 *   many times one is placed
	 */
	const usdz = async (root) => {
		let file = null
		await useExport().exportAsUSDZ(root, 'model', { millimetresPerUnit: 1000, onFile: async (blob) => { file = blob } })
		const files = unzipSync(new Uint8Array(await file.arrayBuffer()))
		const sizes = Object.keys(files).filter((name) => name.startsWith('geometries/')).map((name) => {
			const points = /point3f\[\] points = \[(.*?)\]/s.exec(strFromU8(files[name]))[1]
			const numbers = [...points.matchAll(/-?[\d.]+(?:e-?\d+)?/g)].map(Number)
			return new THREE.Box3().setFromArray(numbers).getSize(new THREE.Vector3()).toArray()
		})
		return { sizes, placed: strFromU8(files['model.usda']).match(/prepend references/g).length }
	}

	it('writes a rigged model in the pose it is in', async () => {
		const { sizes } = await usdz(riggedBox({ bend: Math.PI / 2 }).root)

		expect(sizes).toHaveLength(1)
		sizes[0].forEach((n, i) => expect(n).toBeCloseTo([1.15, 1.15, 0.3][i], 4))
	})

	it('writes every copy of a part drawn many times', async () => {
		// three's exporter remarks on the mirrored copy
		jest.spyOn(console, 'warn').mockImplementation(() => {})
		const root = copiedBox()
		const children = [...root.children]

		const { sizes, placed } = await usdz(root)

		// One shape, placed three times
		expect(sizes).toHaveLength(1)
		expect(placed).toBe(3)
		expect(root.children).toEqual(children)
		expect(children[0].children).toHaveLength(0)
	})
})
