/**
 * @jest-environment node
 *
 * Text, dimensions and survey points lying in a model from a DXF are seen with it and are no
 * part of its shape: what is printed, measured, compared or written as a mesh is the model.
 */
import { Vector3 } from 'three'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { samplePoints } from '../../../src/compare/samplePoints.js'
import { useExport } from '../../../src/composables/useExport.js'
import { useModelStats } from '../../../src/composables/useModelStats.js'
import { buildDrawing } from '../../../src/drawings/buildDrawing.js'
import { readDxf } from '../../../src/drawings/readDxf.js'
import { bedAxes, modelExtentMm } from '../../../src/printCheck/buildVolume.js'
import { measuredObjects } from '../../../src/printCheck/surfaceMeasures.js'
import { createOverlaySet } from '../../../src/printCheck/surfaceOverlay.js'
import { extractModelStats } from '../../../src/stats/extractStats.js'
import { getGeometryStats } from '../../../src/utils/modelMeasures.js'
import { exportScope } from '../../../src/utils/shownForExport.js'
import { hasSurface, parseInMillimetres } from '../../../src/utils/slicerExport.js'
import { block, dxfFile, font, layer, line } from '../helpers/dxfFile.js'

jest.mock('../../../src/utils/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }))

const S = 20
const face = (...corners) => [0, '3DFACE', 8, 'CUBE', ...corners.flatMap(([x, y, z], i) => [10 + i, x, 20 + i, y, 30 + i, z])]
const cube = [
	face([0, 0, 0], [0, S, 0], [S, S, 0], [S, 0, 0]), face([0, 0, S], [S, 0, S], [S, S, S], [0, S, S]),
	face([0, 0, 0], [S, 0, 0], [S, 0, S], [0, 0, S]), face([S, 0, 0], [S, S, 0], [S, S, S], [S, 0, S]),
	face([S, S, 0], [0, S, 0], [0, S, S], [S, S, S]), face([0, S, 0], [0, 0, 0], [0, 0, S], [0, S, S]),
]
const LABEL = [0, 'TEXT', 8, 'NOTES', 10, 60, 20, 0, 30, 0, 40, 5, 1, 'PART No. 12']
const POINT = [0, 'POINT', 8, 'SURVEY', 10, 0, 20, 90, 30, 3]
const DIMENSION = [0, 'DIMENSION', 8, 'DIM', 2, '*D1', 10, 0, 20, -40, 30, 0, 11, 5, 21, -40, 31, 0, 70, 32]

/** A 20 mm cube with a label, a dimension and a survey point beside it. */
let root
beforeAll(async () => {
	jest.spyOn(console, 'log').mockImplementation(() => {})
	// USDZExporter's, of materials with two sides
	jest.spyOn(console, 'warn').mockImplementation(() => {})
	const layers = ['CUBE', 'NOTES', 'SURVEY', 'DIM'].map((name) => layer(name))
	root = buildDrawing(await readDxf(dxfFile({ layers, blocks: [block('*D1', [line([0, -40], [S, -40])])], entities: [...cube, LABEL, POINT, DIMENSION] }), font))
	root.updateMatrixWorld(true)
})
afterAll(() => {
	console.log.mockRestore()
	console.warn.mockRestore()
})

const partOf = (name) => root.children.find((group) => group.name === name)

test('the label, the dimension and the point are in the model', () => {
	expect(root.children.map(({ name }) => name).sort()).toEqual(['CUBE', 'DIM', 'NOTES', 'SURVEY'])
})

test('Print check measures the cube, and colours only it', () => {
	expect(measuredObjects(root).map(({ parent }) => parent.name)).toEqual(['CUBE'])
	const { width, depth, height } = modelExtentMm(root, bedAxes('y'), 1)
	expect([width, depth, height].map((size) => Math.round(size * 1e4) / 1e4)).toEqual([S, S, S])
	const meshes = []
	createOverlaySet({ add: jest.fn(), remove: jest.fn() }, root, (mesh) => {
		meshes.push(mesh.parent.name)
		return mesh.material.clone()
	}).dispose()
	expect(meshes).toEqual(['CUBE'])
})

test('Align samples the cube alone', () => {
	const points = samplePoints(root, 2000, 1)
	const [x, y] = [[], []]
	points.forEach((value, i) => (i % 3 === 0 ? x : i % 3 === 1 ? y : []).push(value))
	expect(Math.max(...x) - Math.min(...x)).toBeLessThanOrEqual(S + 1e-3)
	expect(Math.max(...y) - Math.min(...y)).toBeLessThanOrEqual(S + 1e-3)
})

test('the statistics have the cube\'s size, in the panel and beside the file', () => {
	const size = (at) => [at.x, at.y, at.z].map((side) => Math.round(side * 1e4) / 1e4)
	expect(getGeometryStats(root)).toMatchObject({ faces: 12, meshes: 1, points: 0 })
	expect(size(useModelStats().analyzeModel(root, 'part.dxf').boundingBox)).toEqual([S, S, S])
	const kept = extractModelStats(root, { filename: 'part.dxf' })
	expect(size(new Vector3(...kept.size))).toEqual([S, S, S])
	expect(kept).toMatchObject({ parts: 1, triangles: 12, vertices: 36 })
})

describe('a file of the shape', () => {
	const write = async (writer, options = {}) => {
		let file = null
		await useExport()[writer](root, 'part', { paced: false, ...options, onFile: async (blob) => { file = new Uint8Array(await blob.arrayBuffer()) } })
		return file
	}

	test('is the cube alone, as STL, OBJ, PLY and 3MF, and the model has its text after', async () => {
		const stl = await write('exportAsSTL')
		expect(new DataView(stl.buffer).getUint32(80, true)).toBe(12)
		expect(strFromU8(await write('exportAsOBJ')).split('\n').filter((row) => /^[flp] /.test(row))).toHaveLength(12)
		expect(strFromU8((await write('exportAsPLY')).subarray(0, 300))).toMatch(/element vertex 36\b/)
		expect(strFromU8(unzipSync(await write('exportAs3MF'))['3D/3dmodel.model']).match(/<triangle /g)).toHaveLength(12)
		expect(partOf('NOTES').children).toHaveLength(1)
	})

	test('is not made of a label alone', async () => {
		await expect(write('exportAsSTL', { chosen: [partOf('NOTES')] })).rejects.toMatchObject({ name: 'NothingToExportError' })
	})

	test('goes to a slicer the same', () => {
		const shown = exportScope({ shown: false, drafting: false })
		const stl = parseInMillimetres(root, 1, () => new STLExporter().parse(root), { shown })
		expect(stl.match(/facet normal/g)).toHaveLength(12)
		expect(hasSurface(partOf('NOTES'), { shown })).toBe(false)
	})

	test('and one that is for looking at has the label too', async () => {
		const usdz = unzipSync(await write('exportAsUSDZ'))
		expect(Object.keys(usdz).filter((name) => name.startsWith('geometries/'))).toHaveLength(2)
	})
})
