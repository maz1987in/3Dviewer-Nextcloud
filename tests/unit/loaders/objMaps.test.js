/**
 * The maps an OBJ's material names. A bump map was taken for a colour and always for one of
 * directions, which drew the part much darker; a map with options (`-bm 1 nrm.png`, as
 * Blender writes it) was looked for by the whole line; bump maps loaded only beside a colour
 * texture; and a mask (`map_d`) was not read, so leaves were drawn as whole rectangles.
 */
import * as THREE from 'three'
import ObjLoader from '../../../src/loaders/types/obj.js'
import { readMtlMap } from '../../../src/loaders/mtlMaps.js'
import { mtlMapPath } from '../../../src/loaders/multiFileHelpers.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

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

const QUAD = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl part\nf 1/1 2/2 3/3 4/4\n'

/** The one colour each picture beside the model is of */
const PICTURES = {
	'wood.png': [120, 80, 40],
	'normal.png': [128, 128, 255],
	'height.png': [128, 128, 128],
	'leaf.png': [40, 120, 40],
	'mask.png': [255, 255, 255],
}

describe('an OBJ material\'s maps', () => {
	let image
	let decoded

	beforeEach(() => {
		// The thumbnail worker's way: no <img> and no document's canvas
		image = global.Image
		delete global.Image
		decoded = []
		global.createImageBitmap = jest.fn(async ({ name }) => {
			decoded.push(name)
			return { width: 1, height: 1, colour: PICTURES[name] }
		})
		global.OffscreenCanvas = class {

			getContext() {
				let drawn
				return {
					drawImage: (picture) => { drawn = picture.colour },
					getImageData: (x, y, w, h) => ({ data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => [...drawn, 255][i % 4]) }),
				}
			}

		}
	})

	afterEach(() => {
		global.Image = image
		delete global.createImageBitmap
		delete global.OffscreenCanvas
	})

	/**
	 * @param {string} lines - The material's, after its newmtl
	 * @param {boolean} [progressive] - As the viewer loads it, its textures after the model
	 * @return {Promise<THREE.Material>} The material, with its maps
	 */
	async function material(lines, progressive = false) {
		const { object3D } = await new ObjLoader().loadModel(new TextEncoder().encode(`mtllib part.mtl\n${QUAD}`).buffer, {
			THREE,
			additionalFiles: [new File([`newmtl part\n${lines}\n`], 'part.mtl'), ...Object.keys(PICTURES).map((name) => new File(['x'], name))],
			progressive,
		})
		await new Promise((resolve) => setTimeout(resolve, 0))
		return object3D.children[0].material
	}

	it.each([true, false])('takes a normal map for numbers, not colours (textures after the model: %s)', async (progressive) => {
		const made = await material('map_Kd wood.png\nmap_Bump normal.png', progressive)

		expect(made.normalMap.colorSpace).toBe(THREE.NoColorSpace)
		expect(made.map.colorSpace).toBe(THREE.SRGBColorSpace)
		expect(made.bumpMap).toBeNull()
	})

	it('takes a grey picture for heights', async () => {
		const made = await material('map_Kd wood.png\nbump height.png')

		expect(made.bumpMap.colorSpace).toBe(THREE.NoColorSpace)
		expect(made.normalMap).toBeNull()
	})

	it('finds a map written after options, and follows them', async () => {
		const made = await material('map_Kd -s 4 2 1 -o 0.5 0.25 0 wood.png\nmap_Bump -bm 0.300000 normal.png\n')

		expect(decoded).toEqual(['wood.png', 'normal.png'])
		expect(made.map.repeat.toArray()).toEqual([4, 2])
		expect(made.map.offset.toArray()).toEqual([0.5, 0.25])
		expect(made.normalScale.toArray()).toEqual([0.3, 0.3])
		expect((await material('bump height.png -bm')).bumpMap).toBeNull()
		expect((await material('bump -bm 0.3 height.png')).bumpScale).toBe(0.3)
	})

	it('loads a bump map in a file without any colour texture', async () => {
		expect((await material('Kd 0.5 0.5 0.5\nmap_Bump normal.png')).normalMap).toBeInstanceOf(THREE.Texture)
		expect((await material('Kd 0.5 0.5 0.5\nmap_Ks wood.png')).specularMap).toBeInstanceOf(THREE.Texture)
	})

	it('cuts a part out by its mask', async () => {
		const made = await material('map_Kd leaf.png\nmap_d mask.png')

		expect(made.alphaMap.colorSpace).toBe(THREE.NoColorSpace)
		// Cut out, rather than blended, so that leaves need no sorting
		expect(made).toMatchObject({ alphaTest: 0.5, transparent: false })
	})

	it('cuts a part out by its colour picture\'s own alpha when the mask names the same', async () => {
		const made = await material('map_Kd leaf.png\nmap_d leaf.png')

		expect(made).toMatchObject({ alphaTest: 0.5, alphaMap: null, transparent: false })
		expect(decoded).toEqual(['leaf.png'])
	})

	it('draws a part whole when its mask is missing', async () => {
		expect(await material('map_Kd leaf.png\nmap_d elsewhere.png')).toMatchObject({ alphaTest: 0, alphaMap: null })
	})
})

it.each([
	'wood.png',
	'my wood.png',
	'-bm 1.000000 nrm.png',
	'-s 4 4 1 -o 0 0 0 maps/wood.png',
	'-clamp on -mm 0 1 C:\\maps\\wood.png',
])('looks for the picture it was fetched as: %s', (value) => {
	expect(readMtlMap(value).path).toBe(mtlMapPath(value))
})
