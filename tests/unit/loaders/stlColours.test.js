/**
 * A binary STL may hold a colour for each face, told by COLOR= in its header (Materialise
 * Magics). three reads them, but the model was drawn in the viewer's grey all the same.
 */
import * as THREE from 'three'
import StlLoader from '../../../src/loaders/types/stl.js'

const OWN_RED = 31
const OWN_BLUE = 31 << 10
const HEADERS_COLOUR = 0x8000

/**
 * @param {number[]} faces - Each face's two bytes of colour
 * @param {?number[]} [colour] - The header's red, green, blue and alpha, null for a plain STL
 * @return {ArrayBuffer} A binary STL
 */
function stl(faces, colour = [0, 255, 0, 255]) {
	const bytes = new Uint8Array(84 + faces.length * 50)
	const view = new DataView(bytes.buffer)
	if (colour) {
		bytes.set([...new TextEncoder().encode('COLOR='), ...colour])
	}
	view.setUint32(80, faces.length, true)
	faces.forEach((face, n) => {
		[0, 0, 1, 0, 0, n, 1, 0, n, 0, 1, n].forEach((value, i) => view.setFloat32(84 + n * 50 + i * 4, value, true))
		view.setUint16(84 + n * 50 + 48, face, true)
	})
	return bytes.buffer
}

const material = async (buffer) => {
	const { object3D } = await new StlLoader().loadModel(buffer, { THREE })
	let mesh
	object3D.traverse((child) => { mesh ??= child.isMesh ? child : undefined })
	return { made: mesh.material, faces: [...Array(mesh.geometry.attributes.position.count / 3).keys()].map((n) => Array.from(mesh.geometry.attributes.color?.array.slice(n * 9, n * 9 + 3) ?? [])) }
}

it('draws each face in its own colour, or in the header\'s', async () => {
	const { made, faces } = await material(stl([OWN_RED, OWN_BLUE, HEADERS_COLOUR]))

	expect(made).toMatchObject({ vertexColors: true, transparent: false, opacity: 1 })
	expect(made.color.getHex()).toBe(0xffffff)
	expect(faces).toEqual([[1, 0, 0], [0, 0, 1], [0, 1, 0]])
})

it('is as see-through as the header says', async () => {
	const { made } = await material(stl([OWN_RED], [0, 0, 0, 51]))

	expect(made).toMatchObject({ transparent: true, opacity: 0.2 })
})

it('is not made invisible by an alpha left blank', async () => {
	const { made } = await material(stl([OWN_RED], [0, 0, 0, 0]))

	expect(made).toMatchObject({ vertexColors: true, transparent: false, opacity: 1 })
})

it.each([
	['no colours', stl([OWN_RED], null)],
	['every colour left blank', stl([0, 0])],
])('draws an STL with %s in the viewer\'s grey', async (name, buffer) => {
	const { made } = await material(buffer)

	expect(made.vertexColors).toBe(false)
	expect(made.color.getHex()).toBe(0x888888)
})
