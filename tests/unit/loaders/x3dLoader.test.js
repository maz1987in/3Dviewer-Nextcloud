/**
 * The X3D loader maps an ImageTexture through three's TextureLoader.
 *
 * It used to decode each texture into an `new Image()` of its own. The background
 * thumbnail worker has no Image, so a textured X3D failed there with "Image is not
 * defined"; three's ImageLoader is what the worker replaces with a bitmap decoder. On the
 * page TextureLoader still decodes through an <img>, as before.
 */

import * as THREE from 'three'
import X3dLoader from '../../../src/loaders/types/x3d.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const QUAD = `<?xml version="1.0" encoding="UTF-8"?>
<X3D profile="Interchange" version="3.3"><Scene><Shape>
<Appearance><Material diffuseColor="0.8 0.8 0.8"/><ImageTexture url='"textures/checker.png" "https://example.invalid/checker.png"'/></Appearance>
<IndexedFaceSet coordIndex="0 1 2 3 -1" texCoordIndex="0 1 2 3 -1"><Coordinate point="0 0 0 1 0 0 1 1 0 0 1 0"/><TextureCoordinate point="0 0 1 0 1 1 0 1"/></IndexedFaceSet>
</Shape></Scene></X3D>`

/** A 1×1 PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

const buffer = text => new TextEncoder().encode(text).buffer

/**
 * @param {object} object3D - Loaded model
 * @return {THREE.Material[]} The material of every mesh
 */
function materials(object3D) {
	const found = []
	object3D.traverse((child) => {
		if (child.isMesh) {
			found.push(child.material)
		}
	})
	return found
}

describe('X3D loader textures', () => {
	let load
	let image

	beforeEach(() => {
		load = jest.spyOn(THREE.TextureLoader.prototype, 'load')
		image = global.Image
	})

	afterEach(() => {
		load.mockRestore()
		global.Image = image
	})

	it('loads a handed texture through TextureLoader, with no Image global', async () => {
		delete global.Image

		const result = await new X3dLoader().loadModel(buffer(QUAD), {
			THREE,
			additionalFiles: [new File([PNG], 'checker.png', { type: 'image/png' })],
		})

		const [material] = materials(result.object3D)
		expect(material.map).toBeInstanceOf(THREE.Texture)
		expect(material.map.colorSpace).toBe(THREE.SRGBColorSpace)
		expect(load).toHaveBeenCalledTimes(1)
		// The handed file, as a data: URI; never the URL the model wrote
		expect(load.mock.calls[0][0]).toMatch(/^data:image\/png;base64,/)
	})

	it('maps a url written as an absolute path or a file: URL by its decoded name', async () => {
		const absolute = QUAD.replace(
			'"textures/checker.png" "https://example.invalid/checker.png"',
			'"file:///C:/My%20Textures/checker%20board.png"',
		)

		const result = await new X3dLoader().loadModel(buffer(absolute), {
			THREE,
			additionalFiles: [new File([PNG], 'checker board.png', { type: 'image/png' })],
		})

		const [material] = materials(result.object3D)
		expect(material.map).toBeInstanceOf(THREE.Texture)
		expect(load.mock.calls[0][0]).toMatch(/^data:image\/png;base64,/)
	})

	it('maps a file: URL with a query and fragment by its name', async () => {
		const withQuery = QUAD.replace(
			'"textures/checker.png" "https://example.invalid/checker.png"',
			'"file:///C:/x/checker.png?v=2#top"',
		)

		const result = await new X3dLoader().loadModel(buffer(withQuery), {
			THREE,
			additionalFiles: [new File([PNG], 'checker.png', { type: 'image/png' })],
		})

		const [material] = materials(result.object3D)
		expect(material.map).toBeInstanceOf(THREE.Texture)
	})

	it('leaves a texture it was not handed off, without loading anything', async () => {
		const result = await new X3dLoader().loadModel(buffer(QUAD), { THREE, additionalFiles: [] })

		const [material] = materials(result.object3D)
		expect(material.map).toBeNull()
		expect(load).not.toHaveBeenCalled()
	})
})

/**
 * @param {string} inScene - What the Scene holds
 * @param {string[]} [companions] - Pictures beside the file
 * @return {Promise<THREE.Mesh[]>} The meshes it is drawn as
 */
async function meshes(inScene, companions = []) {
	const { object3D } = await new X3dLoader().loadModel(buffer(`<X3D profile="Interchange" version="3.3"><Scene>${inScene}</Scene></X3D>`), {
		THREE,
		additionalFiles: companions.map((name) => new File([PNG], name, { type: 'image/png' })),
	})
	object3D.updateMatrixWorld(true)
	const found = []
	object3D.traverse((child) => child.isMesh && found.push(child))
	return found
}

const round = (values) => [...values].map((value) => Math.round(value * 1e4) / 1e4 + 0)
const corners = (mesh) => round(mesh.geometry.attributes.position.array)
const sizeOf = (...parts) => {
	const box = new THREE.Box3()
	parts.forEach((part) => box.expandByObject(part, true))
	return round(box.getSize(new THREE.Vector3()).toArray())
}
// 0x80 as the screen has it, in linear light
const HALF = 0.2159

const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0]
const SQUARE = '<Coordinate point="0 0 0 1 0 0 1 1 0 0 1 0"/>'

describe('X3D geometry', () => {
	it('reads numbers with commas between them', async () => {
		const [mesh] = await meshes(`<Transform translation="1, 2, 3"><Shape>
<Appearance><Material diffuseColor="1, 0, 0"/></Appearance>
<IndexedFaceSet coordIndex="0, 1, 2, -1"><Coordinate point="0 0 0, 1 0 0, 0 1 0"/></IndexedFaceSet></Shape></Transform>`)

		expect(corners(mesh)).toEqual(TRIANGLE)
		expect(mesh.material.color.toArray()).toEqual([1, 0, 0])
		expect(mesh.parent.position.toArray()).toEqual([1, 2, 3])
	})

	it.each([
		['IndexedTriangleSet', `<IndexedTriangleSet index="0 1 2 0 2 3">${SQUARE}</IndexedTriangleSet>`, 2],
		['IndexedTriangleSet, its triangles ended', `<IndexedTriangleSet index="0 1 2 -1 0 2 3 -1">${SQUARE}</IndexedTriangleSet>`, 2],
		['IndexedTriangleStripSet', '<IndexedTriangleStripSet index="0 1 3 2 -1"><Coordinate point="0 0 0 1 0 0 1 1 0 0 1 0"/></IndexedTriangleStripSet>', 2],
		['IndexedTriangleFanSet', `<IndexedTriangleFanSet index="0 1 2 3 -1">${SQUARE}</IndexedTriangleFanSet>`, 2],
		['IndexedQuadSet', `<IndexedQuadSet index="0 1 2 3">${SQUARE}</IndexedQuadSet>`, 2],
		['TriangleSet', '<TriangleSet><Coordinate point="0 0 0 1 0 0 1 1 0 0 0 0 1 1 0 0 1 0"/></TriangleSet>', 2],
		['TriangleStripSet', '<TriangleStripSet stripCount="4"><Coordinate point="0 0 0 1 0 0 0 1 0 1 1 0"/></TriangleStripSet>', 2],
		['TriangleFanSet', `<TriangleFanSet fanCount="4">${SQUARE}</TriangleFanSet>`, 2],
		['QuadSet', `<QuadSet>${SQUARE}</QuadSet>`, 2],
	])('%s', async (_, node, triangles) => {
		const [mesh] = await meshes(`<Shape>${node}</Shape>`)

		expect(corners(mesh)).toHaveLength(triangles * 9)
		expect(sizeOf(mesh)).toEqual([1, 1, 0])
		// All facing the same way
		expect(new Set(round(mesh.geometry.attributes.normal.array.filter((_, i) => i % 3 === 2)))).toEqual(new Set([1]))
	})

	it.each([
		['Box', '<Box size="1 2 3"/>', [1, 2, 3]],
		['Box, at its default size', '<Box/>', [2, 2, 2]],
		['Sphere', '<Sphere radius="2"/>', [4, 4, 4]],
		['Cylinder', '<Cylinder radius="1" height="5"/>', [2, 5, 2]],
		['Cone', '<Cone bottomRadius="1" height="3"/>', [2, 3, 2]],
	])('%s', async (_, node, size) => {
		const [mesh] = await meshes(`<Shape>${node}</Shape>`)

		expect(sizeOf(mesh)).toEqual(size)
	})

	it('leaves out a triangle whose corner the file has no point for', async () => {
		const [mesh] = await meshes('<Shape><IndexedFaceSet coordIndex="0 1 2 -1 0 1 9 -1"><Coordinate point="0 0 0 1 0 0 0 1 0"/></IndexedFaceSet></Shape>')

		expect(corners(mesh)).toEqual(TRIANGLE)
	})

	it.each([
		['nothing with a size', '<Shape><IndexedFaceSet coordIndex="0 1 9 -1"><Coordinate point="0 0 0 1 0 0 0 1 0"/></IndexedFaceSet></Shape>'],
		['a size that is no number', '<Transform scale="Infinity 1 1"><Shape><Box/></Shape></Transform>'],
	])('says there is no geometry for %s, rather than showing an empty view', async (_, inScene) => {
		await expect(meshes(inScene)).rejects.toMatchObject({ type: 'empty' })
	})

	it('maps a texture by the corners when the file gives it no index of its own', async () => {
		const [mesh] = await meshes(`<Shape><IndexedFaceSet coordIndex="0 1 2 -1">${SQUARE}<TextureCoordinate point="0 0 1 0 1 1 0 1"/></IndexedFaceSet></Shape>`)

		expect(round(mesh.geometry.attributes.uv.array)).toEqual([0, 0, 1, 0, 1, 1])
	})
})

describe('X3D copies (USE)', () => {
	it('draws a shape, a geometry, an appearance, a material and a group wherever they are used', async () => {
		const found = await meshes(`
<Transform DEF="Part"><Shape DEF="S"><Appearance DEF="A"><Material DEF="M" diffuseColor="1 0 0"/></Appearance><Box DEF="B"/></Shape></Transform>
<Transform translation="5 0 0"><Shape USE="S"/></Transform>
<Transform translation="10 0 0"><Shape><Appearance><Material USE="M"/></Appearance><Box USE="B"/></Shape></Transform>
<Transform translation="15 0 0"><Shape><Appearance USE="A"/><Box/></Shape></Transform>
<Transform translation="20 0 0"><Transform USE="Part"/></Transform>`)

		expect(found.map((mesh) => mesh.getWorldPosition(new THREE.Vector3()).x)).toHaveLength(5)
		expect(sizeOf(...found)).toEqual([22, 2, 2])
		expect(found.map(({ material }) => material.color.getHex())).toEqual(Array(5).fill(0xff0000))
		// Once in memory
		expect(new Set(found.map(({ geometry }) => geometry)).size).toBe(2)
	})

	it('takes the last node of a name before the copy', async () => {
		const found = await meshes('<Shape><Box DEF="G" size="1 1 1"/></Shape><Shape><Box USE="G"/></Shape><Shape><Box DEF="G" size="3 3 3"/></Shape><Shape><Box USE="G"/></Shape>')

		expect(found.map((mesh) => sizeOf(mesh)[0])).toEqual([1, 1, 3, 3])
	})

	it('uses a texture again, loaded once', async () => {
		const found = await meshes(`<Shape><Appearance><ImageTexture DEF="T" url='"checker.png"'/></Appearance><Box/></Shape>
<Shape><Appearance><Material diffuseColor="1 0 0"/><ImageTexture USE="T"/></Appearance><Box/></Shape>`, ['checker.png'])

		expect(found[0].material.map).toBeInstanceOf(THREE.Texture)
		expect(found[1].material.map).toBe(found[0].material.map)
	})

	it('draws a node that holds a copy of itself once', async () => {
		expect(await meshes('<Group DEF="G"><Shape><Box/></Shape><Group USE="G"/></Group>')).toHaveLength(1)
	})

	it('stops at copies of copies that multiply', async () => {
		const levels = Array.from({ length: 9 }, (_, i) => `<Group DEF="L${i + 1}">${`<Group USE="L${i}"/>`.repeat(10)}</Group>`).join('')

		await expect(meshes(`<Group DEF="L0"><Shape><Box/></Shape></Group>${levels}`)).rejects.toMatchObject({ type: 'parsing' })
	})
})

describe('X3D colours', () => {
	it('are as the file has them on the screen', async () => {
		const [mesh] = await meshes('<Shape><Appearance><Material diffuseColor="0.50196 0.50196 0.50196" emissiveColor="0.50196 0 0" specularColor="0 0 0.50196"/></Appearance><Box/></Shape>')

		expect(round(mesh.material.color.toArray())).toEqual([HALF, HALF, HALF])
		expect(round(mesh.material.emissive.toArray())).toEqual([HALF, 0, 0])
		expect(round(mesh.material.specular.toArray())).toEqual([0, 0, HALF])
	})

	const faces = (attributes, color) => `<Shape><Appearance><Material diffuseColor="0 0 1"/></Appearance>
<IndexedFaceSet coordIndex="0 1 2 -1 0 2 3 -1" ${attributes}>${SQUARE}${color}</IndexedFaceSet></Shape>`
	const [R, G, B, W] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1]]

	it.each([
		['on each vertex', faces('', '<Color color="1 0 0 0 1 0 0 0 1 1 1 1"/>'), [R, G, B, R, B, W]],
		['with an alpha', faces('', '<ColorRGBA color="1 0 0 1 0 1 0 1 0 0 1 1 1 1 1 1"/>'), [R, G, B, R, B, W]],
		['by an index of their own', faces('colorIndex="1 1 1 -1 0 0 0 -1"', '<Color color="1 0 0 0 1 0"/>'), [G, G, G, R, R, R]],
		['on each face', faces('colorPerVertex="false"', '<Color color="1 0 0 0 1 0"/>'), [R, R, R, G, G, G]],
		['on each face, by an index', faces('colorPerVertex="false" colorIndex="1 0"', '<Color color="1 0 0 0 1 0"/>'), [G, G, G, R, R, R]],
	])('%s', async (_, inScene, colours) => {
		const [mesh] = await meshes(inScene)

		expect(round(mesh.geometry.attributes.color.array)).toEqual(colours.flat())
		// In place of the material's own
		expect(mesh.material).toMatchObject({ vertexColors: true, color: { r: 1, g: 1, b: 1 } })
	})
})

describe('X3D Transform', () => {
	it('turns and grows about its center', async () => {
		const loader = new X3dLoader()
		const doc = new DOMParser().parseFromString('<Transform center="1 0 0" rotation="0 0 1 1.5707963" scale="2 2 2" translation="0 0 5"/>', 'application/xml')
		const group = new THREE.Group()
		loader.applyTransform(doc.documentElement, group, THREE)
		group.updateMatrixWorld(true)

		// The centre itself only moves by the translation
		expect(round(new THREE.Vector3(1, 0, 0).applyMatrix4(group.matrixWorld).toArray())).toEqual([1, 0, 5])
		expect(round(new THREE.Vector3(2, 0, 0).applyMatrix4(group.matrixWorld).toArray())).toEqual([1, 2, 5])
	})

	it('stretches along the axes scaleOrientation turns to', async () => {
		const loader = new X3dLoader()
		const doc = new DOMParser().parseFromString('<Transform center="1 0 0" scale="3 1 1" scaleOrientation="0 0 1 0.7853982"/>', 'application/xml')
		const group = new THREE.Group()
		const inside = loader.applyTransform(doc.documentElement, group, THREE)
		group.updateMatrixWorld(true)

		const moved = (x, y) => round(new THREE.Vector3(1 + x, y, 0).applyMatrix4(inside.matrixWorld).sub(new THREE.Vector3(1, 0, 0)).toArray())
		expect(moved(1, 1)).toEqual([3, 3, 0])
		expect(moved(1, -1)).toEqual([1, -1, 0])
	})
})
