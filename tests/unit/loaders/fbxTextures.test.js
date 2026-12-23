/**
 * An FBX whose pictures are not all beside it. The loader stood a one-pixel picture in for
 * each it lacked and meant to take it off again by its size, but no picture has a size
 * until the browser has decoded it: the parts were drawn in the pixel's green, or black
 * where it stood in for a normal map.
 */
import * as THREE from 'three'
import FbxLoader from '../../../src/loaders/types/fbx.js'
import { texturedFbx } from './fixtures/texturedFbx.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// Base64 of a picture no browser can show
const BROKEN = btoa('broken')

/** An <img> answers here as in a browser; jsdom's never does */
let setSource
beforeAll(() => {
	setSource = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
	Object.defineProperty(HTMLImageElement.prototype, 'src', {
		configurable: true,
		set(url) {
			const shown = /^data:image\/(png|jpeg)/.test(url) && !url.endsWith(BROKEN)
			setTimeout(() => this.dispatchEvent(new Event(shown ? 'load' : 'error')), 0)
		},
	})
})
afterAll(() => Object.defineProperty(HTMLImageElement.prototype, 'src', setSource))

const SLOTS = ['map', 'normalMap', 'bumpMap', 'specularMap', 'emissiveMap', 'alphaMap', 'aoMap', 'displacementMap', 'envMap']

/**
 * @param {object[]} cubes - As texturedFbx() takes them
 * @param {string[]} [companions] - The pictures beside the file
 * @param {string[]} [broken] - Those of them that can't be shown
 * @return {Promise<{materials: Record<string, THREE.Material>, context: object}>} Each cube's material
 */
async function load(cubes, companions = [], broken = []) {
	const encoded = new TextEncoder().encode(texturedFbx(cubes))
	const context = {
		THREE,
		additionalFiles: companions.map((name) => new File([broken.includes(name) ? 'broken' : 'x'], name, { type: 'image/png' })),
	}
	const { object3D } = await new FbxLoader().loadModel(encoded.buffer.slice(0, encoded.byteLength), context)
	const materials = {}
	object3D.traverse((child) => {
		if (child.isMesh) {
			materials[child.name] = child.material
		}
	})
	return { materials, context }
}

// Light enough to be shown as it is by a model without any picture (its clay colours)
const AMBER = [0.9, 0.7, 0.2]
const amber = new THREE.Color().setRGB(...AMBER, THREE.SRGBColorSpace)

describe('an FBX with a picture that is not beside it', () => {
	it('keeps the file\'s colour, with no texture, and says which is missing', async () => {
		const { materials, context } = await load([{ name: 'body', color: AMBER, textures: { DiffuseColor: 'body.png' } }])

		expect(materials.body.map).toBeNull()
		expect(materials.body.color.getHex()).toBe(amber.getHex())
		expect(context.missingTextures).toEqual(['body.png'])
	})

	it.each(['phong', 'lambert'])('has no texture of any other kind either (%s)', async (shading) => {
		const { materials, context } = await load([{
			name: 'body',
			color: AMBER,
			shading,
			textures: {
				NormalMap: 'n.png',
				Bump: 'b.png',
				SpecularColor: 's.png',
				EmissiveColor: 'e.png',
				TransparentColor: 'a.png',
				DisplacementColor: 'd.png',
				ReflectionColor: 'r.png',
			},
		}])

		expect(SLOTS.filter((slot) => materials.body[slot])).toEqual([])
		// See-through only for the picture that said where
		expect(materials.body).toMatchObject({ transparent: false, opacity: 1 })
		expect(context.missingTextures).toEqual(['n.png', 'b.png', 's.png', 'e.png', 'a.png', 'd.png', 'r.png'])
	})

	it('keeps the pictures it does have, and does not name them', async () => {
		const { materials, context } = await load([
			{ name: 'body', color: AMBER, textures: { DiffuseColor: 'body.png' } },
			{ name: 'eye', color: AMBER, textures: { DiffuseColor: 'eye.png', NormalMap: 'body.png' } },
		], ['body.png'])

		expect(materials.body.map).toBeInstanceOf(THREE.Texture)
		expect(materials.body.color.getHex()).toBe(0xffffff)
		expect(materials.eye.map).toBeNull()
		expect(materials.eye.color.getHex()).toBe(amber.getHex())
		expect(materials.eye.normalMap).toBeInstanceOf(THREE.Texture)
		expect(context.missingTextures).toEqual(['eye.png'])
	})

	it('reports nothing for a file with all its pictures', async () => {
		const { context } = await load([{ name: 'body', color: AMBER, textures: { DiffuseColor: 'body.png' } }], ['body.png'])

		expect(context.missingTextures).toBeUndefined()
	})

	it('has none of a picture that is there but can\'t be shown, and names it', async () => {
		const { materials, context } = await load([
			{ name: 'body', color: AMBER, textures: { DiffuseColor: 'body.png' } },
			{ name: 'eye', color: AMBER, textures: { DiffuseColor: 'eye.png' } },
		], ['body.png', 'eye.png'], ['body.png'])

		expect(materials.body.map).toBeNull()
		expect(materials.body.color.getHex()).toBe(amber.getHex())
		expect(materials.eye.map).toBeInstanceOf(THREE.Texture)
		expect(context.missingTextures).toEqual(['body.png'])
	})

	it('has none of a picture inside the file in a format browsers don\'t show, and names its texture', async () => {
		const { materials, context } = await load([
			{ name: 'body', color: AMBER, textures: { DiffuseColor: 'body.tga' }, embedded: { 'body.tga': btoa('tga') } },
			{ name: 'eye', color: AMBER, textures: { DiffuseColor: 'eye.png' }, embedded: { 'eye.png': btoa('png') } },
		])

		expect(materials.body.map).toBeNull()
		expect(materials.body.color.getHex()).toBe(amber.getHex())
		expect(materials.eye.map).toBeInstanceOf(THREE.Texture)
		// All that is known of it is the name the file gives the texture
		expect(context.missingTextures).toEqual(['DiffuseColor'])
	})
})
