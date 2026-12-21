/**
 * @jest-environment node
 *
 * An export of only the parts showing, through every format with three's real exporters:
 * the parts the Parts panel hid are not in the file, nor the own geometry of the mesh
 * above a part isolated inside it; Exploded view's parts are still written together;
 * and with nothing showing there is no file. (The node environment, because fflate
 * cannot read a jsdom Uint8Array; GLTFExporter's FileReader is given below.)
 */
import * as THREE from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { useExport } from '../../../src/composables/useExport.js'
import { useExplodedView } from '../../../src/composables/useExplodedView.js'
import { createPartsModel, createPartsVisibility } from '../../../src/utils/partsTree.js'
import { withExportState, withMillimetres } from '../../../src/utils/ownDisplayState.js'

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

const box = (name) => {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name }))
	mesh.name = name
	return mesh
}

/**
 * Housing, Bolt and Body side by side; Wheel and Door inside Body, which is a mesh too.
 *
 * @return {object} The model, its rows by name, and the Parts panel's visibility
 */
function assembly() {
	const root = new THREE.Group()
	root.name = 'Model'
	const body = box('Body')
	body.add(box('Wheel'), box('Door'))
	root.add(box('Housing'), box('Bolt'), body)
	root.children.forEach((child, i) => { child.position.x = i * 2 })
	new THREE.Scene().add(root)
	root.updateMatrixWorld(true)
	const model = createPartsModel(root)
	const rows = {}
	const walk = (list) => list.forEach((row) => {
		rows[row.label] = row
		if (row.expandable) walk(model.childrenOf(row))
	})
	walk(model.topLevel())
	return { root, rows, visibility: createPartsVisibility(model) }
}

const BOX_TRIANGLES = 12
const BOX_VERTICES = 24

/** What each format's file says about how many boxes are in it */
const boxesIn = {
	stl: (bytes) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(80, true) / BOX_TRIANGLES,
	obj: (bytes) => strFromU8(bytes).split('\n').filter((line) => line.startsWith('o ')).length,
	ply: (bytes) => Number(/element vertex (\d+)/.exec(strFromU8(bytes.subarray(0, 300)))[1]) / BOX_VERTICES,
	'3mf': (bytes) => (strFromU8(unzipSync(bytes)['3D/3dmodel.model']).match(/<object /g) ?? []).length,
	usdz: (bytes) => Object.keys(unzipSync(bytes)).filter((name) => name.startsWith('geometries/')).length,
	glb: (bytes) => {
		const view = new DataView(bytes.buffer, bytes.byteOffset)
		const json = JSON.parse(strFromU8(bytes.subarray(20, 20 + view.getUint32(12, true))))
		return json.nodes.filter((node) => node.mesh !== undefined).length
	},
}

const WRITERS = {
	stl: 'exportAsSTL',
	obj: 'exportAsOBJ',
	ply: 'exportAsPLY',
	'3mf': 'exportAs3MF',
	usdz: 'exportAsUSDZ',
	glb: 'exportAsGLB',
}

/**
 * @param {string} format - A key of WRITERS
 * @param {THREE.Object3D} root - The model
 * @param {object} [options] - For the export
 * @return {Promise<Uint8Array>} The file
 */
async function write(format, root, options = {}) {
	let file = null
	await useExport()[WRITERS[format]](root, 'model', {
		...options,
		onFile: async (blob) => { file = new Uint8Array(await blob.arrayBuffer()) },
	})
	return file
}

describe.each(Object.keys(WRITERS))('a %s of only the parts showing', (format) => {
	it('leaves out a part the Parts panel hid, and puts it back in the model after', async () => {
		const { root, rows, visibility } = assembly()
		visibility.setHidden(rows.Bolt, true)

		expect(boxesIn[format](await write(format, root, { shownOnly: true }))).toBe(4)
		expect(root.children.map((child) => child.name)).toEqual(['Housing', 'Bolt', 'Body'])
	})

	it('writes only an isolated part, not the mesh it is inside', async () => {
		const { root, rows, visibility } = assembly()
		visibility.isolate(rows.Wheel)

		expect(boxesIn[format](await write(format, root, { shownOnly: true }))).toBe(1)
		expect(root.children[2].isMesh).toBe(true)
		expect(root.children[2].children.map((child) => child.name)).toEqual(['Wheel', 'Door'])
	})

	it('makes no file when nothing it can hold is showing', async () => {
		const { root, rows, visibility } = assembly()
		;['Housing', 'Bolt', 'Body'].forEach((name) => visibility.setHidden(rows[name], true))

		await expect(write(format, root, { shownOnly: true })).rejects.toMatchObject({ name: 'NothingToExportError' })
	})
})

describe.each(Object.keys(WRITERS))('a %s of only the parts chosen', (format) => {
	it('writes the parts chosen, not the mesh they are inside nor the rest, and leaves the model whole', async () => {
		const { root, rows } = assembly()

		expect(boxesIn[format](await write(format, root, { chosen: [rows.Wheel.head, rows.Bolt.head] }))).toBe(2)
		expect(root.children.map((child) => child.name)).toEqual(['Housing', 'Bolt', 'Body'])
		expect(root.children[2].isMesh).toBe(true)
	})

	it('with only the parts showing too, leaves out a chosen part that is hidden', async () => {
		const { root, rows, visibility } = assembly()
		visibility.setHidden(rows.Bolt, true)

		expect(boxesIn[format](await write(format, root, { shownOnly: true, chosen: [rows.Wheel.head, rows.Bolt.head] }))).toBe(1)
	})

	it('makes no file when the parts chosen hold nothing it can write', async () => {
		const { root, rows, visibility } = assembly()
		visibility.setHidden(rows.Bolt, true)

		await expect(write(format, root, { shownOnly: true, chosen: [rows.Bolt.head] })).rejects.toMatchObject({ name: 'NothingToExportError' })
	})
})

describe('without shownOnly', () => {
	it('an STL still holds every part, as it does today', async () => {
		const { root, rows, visibility } = assembly()
		visibility.setHidden(rows.Bolt, true)

		expect(boxesIn.stl(await write('stl', root))).toBe(5)
	})
})

describe('an STL of the parts showing while Exploded view is on', () => {
	it('writes them together, as the assembled model without the hidden part', async () => {
		const assembled = assembly()
		assembled.root.remove(assembled.root.children[1])
		// Turned Z up, as an STL is written
		const expected = withExportState(assembled.root, () => withMillimetres(assembled.root, 1, () => new STLExporter().parse(assembled.root, { binary: true }), { zUp: true }))

		const { root, rows, visibility } = assembly()
		const view = useExplodedView()
		view.init(root)
		view.toggle()
		view.setFactor(1)
		root.updateMatrixWorld(true)
		visibility.setHidden(rows.Bolt, true)

		const written = await write('stl', root, { shownOnly: true })

		expect(Buffer.from(written).equals(Buffer.from(new Uint8Array(expected.buffer ?? expected)))).toBe(true)
	})
})
