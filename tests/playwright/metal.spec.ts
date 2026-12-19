/**
 * Metal shows its surroundings, so without any it is drawn all but black. Both viewers give it
 * a room to reflect (src/utils/metalReflections.js), handed to three as one it prepared itself.
 * That rests on how three marks and counts such a room, so a three update that changes it
 * should fail here: as dark metal, or as three preparing the room again, which takes many
 * seconds on a computer without a graphics card.
 */
import { test, expect, type Page } from '@playwright/test'
import { startServer, openViewer } from './helpers/viewerServer'

let server: { url: string, close: () => Promise<void> }
test.beforeAll(async () => { server = await startServer() })
test.afterAll(async () => { await server.close() })

/** A 1 m cube of polished red metal, each face with corners of its own. */
function metalCube(): Buffer {
	const positions: number[] = []
	const normals: number[] = []
	const indices: number[] = []
	for (const axis of [0, 1, 2]) {
		for (const side of [-0.5, 0.5]) {
			const first = positions.length / 3
			for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
				const corner = [0, 0, 0]
				corner[axis] = side
				corner[(axis + 1) % 3] = u
				corner[(axis + 2) % 3] = v
				positions.push(...corner)
				normals.push(...[0, 1, 2].map((a) => (a === axis ? side * 2 : 0)))
			}
			indices.push(...(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => first + i))
		}
	}
	const binary = Buffer.concat([Buffer.from(new Float32Array(positions).buffer), Buffer.from(new Float32Array(normals).buffer), Buffer.from(new Uint16Array(indices).buffer)])
	const json = Buffer.from(JSON.stringify({
		asset: { version: '2.0' },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
		materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0.02, 0.02, 1], metallicFactor: 1, roughnessFactor: 0.4 } }],
		accessors: [
			{ bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
			{ bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
			{ bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
		],
		bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 288 }, { buffer: 0, byteOffset: 288, byteLength: 288 }, { buffer: 0, byteOffset: 576, byteLength: 72 }],
		buffers: [{ byteLength: binary.length }],
	}))
	const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, ' ')])
	const header = Buffer.alloc(20)
	header.write('glTF', 0)
	header.writeUInt32LE(2, 4)
	header.writeUInt32LE(28 + padded.length + binary.length, 8)
	header.writeUInt32LE(padded.length, 12)
	header.write('JSON', 16)
	const chunk = Buffer.alloc(8)
	chunk.writeUInt32LE(binary.length, 0)
	chunk.write('BIN\0', 4)
	return Buffer.concat([header, padded, chunk, binary])
}

const CUBE = { id: 9400, name: 'metal.glb', body: metalCube() }

/** The red of the middle of the picture, where the cube is, 0 to 255 */
const redInTheMiddle = (page: Page, canvas: string) => page.locator(canvas).first().evaluate((element) => {
	const copy = document.createElement('canvas')
	copy.width = copy.height = 1
	const context = copy.getContext('2d')!
	const { width, height } = element as HTMLCanvasElement
	context.drawImage(element as HTMLCanvasElement, width / 2, height / 2, 1, 1, 0, 0, 1, 1)
	const [red, green] = context.getImageData(0, 0, 1, 1).data
	return green < red / 2 || red < 20 ? red : -1
})

test('metal has its colour in the full viewer, and three does not prepare the room again', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, CUBE, { user: 'alice', openPanel: false })
	await expect.poll(() => redInTheMiddle(page, '.three-viewer > canvas')).toBeGreaterThan(90)

	const programs = await page.evaluate(() => {
		const { renderer } = (window as any).__THREEDVIEWER_APP.$.subTree.component.proxy.$refs.viewer
		const gl = renderer.getContext()
		return renderer.info.programs.map(({ name, program }: any) => ({
			name,
			levels: gl.getAttachedShaders(program).map((shader: WebGLShader) => gl.getShaderSource(shader)!.match(/#define ENVMAP_MAX_LOD (\S+)/)?.[1]).find(Boolean) ?? null,
		}))
	})
	// The roughest level is the sixth, as three's own room has it
	expect(programs.map(({ levels }: any) => levels).filter(Boolean)).toEqual(['5.0'])
	expect(programs.map(({ name }: any) => name).filter((name: string) => /PMREM|GGX|blur|cubemap/i.test(name))).toEqual([])
	expect(errors).toEqual([])
})

test('metal has its colour in the light viewer', async ({ page }) => {
	const { errors } = await openViewer(page, server.url, CUBE, { user: null, publicToken: 'metaltok', lite: true })

	await expect.poll(() => redInTheMiddle(page, 'canvas')).toBeGreaterThan(90)
	expect(errors).toEqual([])
})
