/**
 * The colours an OBJ's materials are drawn in are those its MTL file gives. A channel of 0
 * is 0: a black part is black, a red one red. A Kd of one number is a grey, as the format
 * has it (r, and g and b equal to r).
 */
import * as THREE from 'three'
import ObjLoader from '../../../src/loaders/types/obj.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

if (typeof Blob.prototype.text !== 'function') {
	Blob.prototype.text = function() {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(reader.result)
			reader.onerror = reject
			reader.readAsText(this)
		})
	}
}
if (typeof Blob.prototype.arrayBuffer !== 'function') {
	Blob.prototype.arrayBuffer = function() {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(reader.result)
			reader.onerror = reject
			reader.readAsArrayBuffer(this)
		})
	}
}

const TRIANGLE = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl part\nf 1 2 3\n'

/**
 * @param {string} material - The lines of the MTL's one material, "part"
 * @return {Promise<THREE.Material>} What the triangle is drawn with
 */
async function loaded(material, { library = `newmtl part\n${material}\n`, progressive = false } = {}) {
	const mtl = new File([library], 'part.mtl', { type: 'model/mtl' })
	const { object3D } = await new ObjLoader().loadModel(new TextEncoder().encode(`mtllib part.mtl\n${TRIANGLE}`).buffer, {
		THREE,
		filename: 'part.obj',
		additionalFiles: [mtl],
		progressive,
	})
	let found = null
	object3D.traverse((child) => {
		if (child.isMesh) {
			found = [].concat(child.material)[0]
		}
	})
	return found
}

const rgb = (color) => [color.r, color.g, color.b].map((value) => Math.round(value * 1000) / 1000)

describe('MTL colours', () => {
	it.each([
		['red', 'Kd 0.8 0 0', [0.8, 0, 0]],
		['black', 'Kd 0.000000 0.000000 0.000000', [0, 0, 0]],
		['blue', 'Kd 0 0 1', [0, 0, 1]],
		['a grey given once', 'Kd 0.5', [0.5, 0.5, 0.5]],
		['white when it gives no number', 'Kd x', [1, 1, 1]],
		// As the format has it: green and blue that are not given are the red
		['a grey given once, with a comment after it', 'Kd 0.5 # grey', [0.5, 0.5, 0.5]],
		['given twice', 'Kd 0.2 0.4', [0.2, 0.4, 0.2]],
		// Written by an exporter that formats numbers for a locale with decimal commas
		['written with decimal commas', 'Kd 0,8 0,8 0,8', [0.8, 0.8, 0.8]],
	])('a Kd that is %s is drawn so', async (_, line, expected) => {
		expect(rgb((await loaded(line)).color)).toEqual(expected)
	})

	it('a specular colour of 0 in one channel is 0 there, and one given once is a grey', async () => {
		expect(rgb((await loaded('Kd 1 1 1\nKs 0.5 0 0.25')).specular)).toEqual([0.5, 0, 0.25])
		expect(rgb((await loaded('Kd 1 1 1\nKs 0.3')).specular)).toEqual([0.3, 0.3, 0.3])
	})

	// Some exporters write a textured material's colour as 0 0 0. It used to be read as white,
	// so its texture showed; a near-black one is still taken as meant (see parseMtlManually)
	it('a textured material whose Kd is 0 0 0 shows its texture as it is', async () => {
		const material = await loaded('Kd 0 0 0\nmap_Kd wood.png')

		expect(rgb(material.color)).toEqual([1, 1, 1])
	})

	// The viewer loads textures after the model shows, and puts grey in for a black colour
	// meanwhile; a material with no colour texture keeps its colour, as in a thumbnail
	it('a black material with only a bump map stays black in the viewer', async () => {
		const library = 'newmtl wood\nKd 0.8 0.8 0.8\nmap_Kd wood.png\nnewmtl part\nKd 0 0 0\nmap_Bump tread.png\n'

		expect(rgb((await loaded('', { library, progressive: true })).color)).toEqual([0, 0, 0])
	})
})
