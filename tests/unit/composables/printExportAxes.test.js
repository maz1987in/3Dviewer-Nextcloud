/**
 * @jest-environment node
 *
 * What a slicer gets: an STL, OBJ or PLY is read as millimetres with Z up, so Export's STL
 * and Send to Slicer write the model that way, with three's real exporters. What stands
 * in the viewer stands on the bed: an STL opened and written again holds the numbers it
 * came with, and a glTF, in metres with Y up, is written in millimetres, standing.
 */
import * as THREE from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { useExport } from '../../../src/composables/useExport.js'
import { withMillimetres } from '../../../src/utils/ownDisplayState.js'
import { parseInMillimetres } from '../../../src/utils/slicerExport.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// A wedge 10 wide (x), 20 deep (y) and 30 tall (z), as an STL from CAD holds it
const FILE_TRIANGLES = [
	[0, 0, 0], [10, 0, 0], [0, 20, 0],
	[0, 0, 0], [0, 20, 0], [0, 0, 30],
]

/**
 * The wedge as the viewer opens an STL: Z up turned to the viewer's Y up (loaders/types/stl.js)
 *
 * @return {THREE.Group} The model
 */
function openedStl() {
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(FILE_TRIANGLES.flat(), 3))
	const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial())
	mesh.rotation.x = -Math.PI / 2
	const root = new THREE.Group()
	root.add(mesh)
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	return root
}

/**
 * A box 0.1 m tall (y), 0.02 m wide and 0.04 m deep, as a glTF holds it
 *
 * @return {THREE.Group} The model
 */
function gltfBox() {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.04), new THREE.MeshStandardMaterial())
	mesh.position.y = 0.05
	const root = new THREE.Group()
	root.add(mesh)
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	return root
}

const sizeOf = (geometry) => {
	geometry.computeBoundingBox()
	return geometry.boundingBox.getSize(new THREE.Vector3())
}

const corners = (geometry) => {
	const position = geometry.getAttribute('position')
	return Array.from({ length: position.count }, (_, i) => [position.getX(i), position.getY(i), position.getZ(i)].map((n) => Math.round(n * 1000) / 1000 || 0))
}

/**
 * Export's STL of the model, read back as a slicer reads it
 *
 * @param {THREE.Object3D} root - The model
 * @param {number} millimetresPerUnit - Millimetres per scene unit
 * @return {Promise<THREE.BufferGeometry>}
 */
async function exportedStl(root, millimetresPerUnit) {
	let file = null
	await useExport().exportAsSTL(root, 'model', { millimetresPerUnit, paced: false, onFile: async (blob) => { file = blob } })
	return new STLLoader().parse(await file.arrayBuffer())
}

describe('Export as STL', () => {
	it('writes an STL opened in the viewer with the numbers it came with', async () => {
		const geometry = await exportedStl(openedStl(), 1)

		expect(corners(geometry)).toEqual(FILE_TRIANGLES)
	})

	it('writes a glTF in millimetres, standing on the bed', async () => {
		const size = sizeOf(await exportedStl(gltfBox(), 1000))

		expect(size.x).toBeCloseTo(20, 3)
		expect(size.y).toBeCloseTo(40, 3)
		expect(size.z).toBeCloseTo(100, 3)
	})

	it('leaves the model where the viewer shows it', async () => {
		const root = openedStl()
		const mesh = root.children[0]
		const before = mesh.matrixWorld.clone()

		await exportedStl(root, 1000)

		expect(mesh.matrixWorld.equals(before)).toBe(true)
		expect(mesh.rotation.x).toBeCloseTo(-Math.PI / 2, 10)
	})
})

describe('Send to Slicer', () => {
	it('sends an STL opened in the viewer with the numbers it came with', () => {
		const root = openedStl()
		const bytes = parseInMillimetres(root, 1, () => new STLExporter().parse(root, { binary: true }))

		expect(corners(new STLLoader().parse(bytes.buffer))).toEqual(FILE_TRIANGLES)
	})

	it('sends a glTF as an OBJ in millimetres, standing', () => {
		const root = gltfBox()
		const obj = parseInMillimetres(root, 1000, () => new OBJExporter().parse(root))
		const heights = [...obj.matchAll(/^v (\S+) (\S+) (\S+)/gm)].map((m) => Number(m[3]))

		expect(Math.min(...heights)).toBeCloseTo(0, 3)
		expect(Math.max(...heights)).toBeCloseTo(100, 3)
	})
})

describe('withMillimetres with Z up', () => {
	it('turns (x, y, z) to (x, −z, y), a turn that keeps each face pointing out', () => {
		const geometry = new THREE.BufferGeometry()
		geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
		const root = new THREE.Group()
		root.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial()))
		root.updateMatrixWorld(true)

		const stl = withMillimetres(root, 2, () => new STLExporter().parse(root), { zUp: true })
		const vertices = [...stl.matchAll(/vertex (\S+) (\S+) (\S+)/g)].map((m) => m.slice(1).map((n) => Math.round(Number(n) * 1e6) / 1e6 || 0))

		expect(vertices).toEqual([[0, 0, 0], [2, 0, 0], [0, 0, 2]])
		// The face pointed along +z, towards the viewer; turned, it points along −y
		expect(stl).toMatch(/facet normal 0 -1 0/)
	})

	it('turns a model in millimetres too', () => {
		const root = openedStl()
		const geometry = new THREE.BufferGeometry()
		const stl = withMillimetres(root, 1, () => new STLExporter().parse(root), { zUp: true })
		geometry.setAttribute('position', new THREE.Float32BufferAttribute([...stl.matchAll(/vertex (\S+) (\S+) (\S+)/g)].flatMap((m) => m.slice(1).map(Number)), 3))

		expect(corners(geometry)).toEqual(FILE_TRIANGLES)
	})
})

describe('Export as PLY', () => {
	it('writes a glTF in millimetres, standing, as the viewer reads a PLY back', async () => {
		const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
		let file = null
		await useExport().exportAsPLY(gltfBox(), 'model', { millimetresPerUnit: 1000, onFile: async (blob) => { file = blob } })
		const size = sizeOf(new PLYLoader().parse(await file.arrayBuffer()))

		expect(size.x).toBeCloseTo(20, 3)
		expect(size.y).toBeCloseTo(40, 3)
		expect(size.z).toBeCloseTo(100, 3)
	})
})

describe('a model drawn with Z up, as chosen in Print check', () => {
	/** A pillar 10 x 20 x 60 mm, tall along its own Z: the viewer shows it lying down. */
	function pillar() {
		const root = new THREE.Group()
		root.add(new THREE.Mesh(new THREE.BoxGeometry(10, 20, 60), new THREE.MeshStandardMaterial()))
		new THREE.Scene().add(root)
		root.updateMatrixWorld(true)
		return root
	}
	const rounded = (size) => size.toArray().map((n) => Math.round(n * 1000) / 1000)

	it('stands in an STL, a PLY and a 3MF as it stands on Print check\'s bed', async () => {
		const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
		const { build3MFModelXml } = await import('../../../src/utils/threeMFWriter.js')
		const files = {}
		const options = (name) => ({ up: 'z', paced: false, onFile: async (blob) => { files[name] = await blob.arrayBuffer() } })
		await useExport().exportAsSTL(pillar(), 'model', options('stl'))
		await useExport().exportAsPLY(pillar(), 'model', options('ply'))
		const { xml } = build3MFModelXml(pillar(), { up: 'z' })
		const vertices = [...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map((m) => new THREE.Vector3(...m.slice(1).map(Number)))

		expect(rounded(sizeOf(new STLLoader().parse(files.stl)))).toEqual([10, 20, 60])
		expect(rounded(sizeOf(new PLYLoader().parse(files.ply)))).toEqual([10, 20, 60])
		expect(rounded(new THREE.Box3().setFromPoints(vertices).getSize(new THREE.Vector3()))).toEqual([10, 20, 60])
	})

	it('does in a 3MF written by Export too', async () => {
		const { unzipSync, strFromU8 } = await import('three/examples/jsm/libs/fflate.module.js')
		let file = null
		await useExport().exportAs3MF(pillar(), 'model', { up: 'z', onFile: async (blob) => { file = await blob.arrayBuffer() } })
		const xml = strFromU8(unzipSync(new Uint8Array(file))['3D/3dmodel.model'])

		expect(Math.max(...[...xml.matchAll(/z="([^"]+)"/g)].map((m) => Number(m[1])))).toBe(30)
	})

	it('stands in the copy a slicer is sent', () => {
		const root = pillar()
		const bytes = parseInMillimetres(root, 1, (model) => new STLExporter().parse(model, { binary: true }), { up: 'z' })

		expect(rounded(sizeOf(new STLLoader().parse(bytes.buffer)))).toEqual([10, 20, 60])
	})

	it('stands in the repaired file', async () => {
		const { buildRepairedFile } = await import('../../../src/printCheck/repairedModel.js')
		const { attributes, index } = new THREE.BoxGeometry(10, 20, 60)
		const parts = [{ positions: attributes.position.array, index: Uint32Array.from(index.array) }]
		const { blob } = await buildRepairedFile(parts, 'stl', { up: 'z' })

		expect(rounded(sizeOf(new STLLoader().parse(await blob.arrayBuffer())))).toEqual([10, 20, 60])
	})
})
