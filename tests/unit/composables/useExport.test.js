/**
 * @jest-environment jsdom
 *
 * Export-pipeline tests. Three.js exporter internals are mocked — Jest can't
 * load `three/examples/jsm/**` (ESM-only) without heavy config, and what we
 * actually want to cover here is the composable's wrapper contract (MIME
 * types, blob sizing, error guards, argument plumbing to the exporter).
 * Real exporter output is exercised by the Playwright smoke suite in a
 * browser where Three's ESM loads natively.
 */

// Matrix4 alone, for the stand-ins' places: three itself loads under Jest
const { Matrix4 } = require('three')

// Fixed payloads returned by each mocked exporter. `mock*` names are the
// only identifiers Jest allows factories to reference (hoisting exception).
const mockStlBytes = new ArrayBuffer(84)
const mockObjText = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl red\nf 1 2 3\nusemtl blue\nf 1 2 3\n'
const mockGlbBytes = new ArrayBuffer(128)
const mockPlyBytes = new ArrayBuffer(96)
const mockUsdzBytes = new Uint8Array(64)
const mock3mfBytes = new Uint8Array(48)

const mockStlParse = jest.fn(() => mockStlBytes)
const mockObjParse = jest.fn(() => mockObjText)
const mockGltfParse = jest.fn((object, onDone) => {
	Promise.resolve().then(() => onDone(mockGlbBytes))
})

jest.mock('three/examples/jsm/exporters/STLExporter.js', () => ({
	STLExporter: jest.fn().mockImplementation(() => ({ parse: mockStlParse })),
}), { virtual: true })

jest.mock('three/examples/jsm/exporters/OBJExporter.js', () => ({
	OBJExporter: jest.fn().mockImplementation(() => ({ parse: mockObjParse })),
}), { virtual: true })

const mockPlyParse = jest.fn(() => mockPlyBytes)
const mockUsdzParseAsync = jest.fn(async () => mockUsdzBytes)
const mockBuild3MF = jest.fn(() => mock3mfBytes)

jest.mock('three/examples/jsm/exporters/PLYExporter.js', () => ({
	PLYExporter: jest.fn().mockImplementation(() => ({ parse: mockPlyParse })),
}), { virtual: true })

jest.mock('three/examples/jsm/exporters/USDZExporter.js', () => ({
	USDZExporter: jest.fn().mockImplementation(() => ({ parseAsync: mockUsdzParseAsync })),
}), { virtual: true })

jest.mock('../../../src/utils/threeMFWriter.js', () => ({
	build3MF: mockBuild3MF,
}))

jest.mock('three/examples/jsm/exporters/GLTFExporter.js', () => ({
	GLTFExporter: jest.fn().mockImplementation(() => ({ parse: mockGltfParse })),
}), { virtual: true })

// Silence the logger so tests don't spew.
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

// Minimal Three.js stand-ins — avoids pulling the real `three` package
// (which is ESM under "type": "module" and would need additional Jest config).
function fakeMesh({ positions, index, material }) {
	const geometry = {
		attributes: { position: { count: positions.length / 3 } },
		index: index ? { count: index.length } : null,
		groups: [],
		addGroup(start, count, materialIndex) {
			this.groups.push({ start, count, materialIndex })
		},
	}
	return {
		isMesh: true,
		geometry,
		material,
		children: [],
		// Where it is: an STL is written turned Z up from it
		matrixWorld: new Matrix4(),
		updateWorldMatrix() {},
		traverse(cb) { cb(this) },
	}
}

function fakeGroup(children) {
	return {
		isMesh: false,
		children,
		matrixWorld: new Matrix4(),
		updateWorldMatrix() {},
		traverse(cb) {
			cb(this)
			for (const c of children) c.traverse(cb)
		},
	}
}

// One triangle's worth of vertices: the least a surface export will take
const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0]

// Capture blobs handed to URL.createObjectURL.
const blobCapture = []
beforeEach(() => {
	blobCapture.length = 0
	global.URL.createObjectURL = jest.fn((blob) => {
		blobCapture.push(blob)
		return 'blob:mock'
	})
	global.URL.revokeObjectURL = jest.fn()
	mockStlParse.mockClear()
	mockObjParse.mockClear()
	mockGltfParse.mockClear()
	mockPlyParse.mockClear()
	mockUsdzParseAsync.mockClear()
	mockBuild3MF.mockClear()
})

// Tight loop that advances timers and flushes microtasks so the exporter's
// progress setTimeout stages don't actually block.
async function run(promise) {
	for (let i = 0; i < 40; i++) {
		await Promise.resolve()
		jest.useFakeTimers ? null : null
	}
	// Real timers are fine — the sleeps total ~1 second.
	return promise
}

const { useExport, getGeometryStats } = require('../../../src/composables/useExport.js')

describe('getGeometryStats', () => {
	it('counts vertices and triangles for an indexed mesh', () => {
		const mesh = fakeMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: [0, 1, 2] })
		expect(getGeometryStats(mesh)).toEqual({ vertices: 3, triangles: 1 })
	})

	it('falls back to position count / 3 when geometry is non-indexed', () => {
		const mesh = fakeMesh({ positions: new Array(18).fill(0) /* 6 verts → 2 tris */ })
		expect(getGeometryStats(mesh)).toEqual({ vertices: 6, triangles: 2 })
	})

	it('sums stats across a group of meshes', () => {
		const m1 = fakeMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: [0, 1, 2] })
		const m2 = fakeMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: [0, 1, 2] })
		const stats = getGeometryStats(fakeGroup([m1, m2]))
		expect(stats.vertices).toBe(6)
		expect(stats.triangles).toBe(2)
	})

	it('skips descendants without geometry', () => {
		const mesh = fakeMesh({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], index: [0, 1, 2] })
		const orphan = { isMesh: false, traverse(cb) { cb(this) } }
		const stats = getGeometryStats(fakeGroup([mesh, orphan]))
		expect(stats.triangles).toBe(1)
	})
})

describe('useExport — blob creation', () => {
	it('exportAsSTL wraps binary output in a model/stl blob', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: [0, 0, 0], index: [0] })

		await run(exp.exportAsSTL(mesh, 'triangle'))

		expect(mockStlParse).toHaveBeenCalledTimes(1)
		expect(mockStlParse).toHaveBeenCalledWith(mesh, { binary: true })
		expect(blobCapture.length).toBe(1)
		const blob = blobCapture[0]
		expect(blob.type).toBe('model/stl')
		expect(blob.size).toBe(mockStlBytes.byteLength)
	})

	it('exportAsOBJ wraps text output in a model/obj blob', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: [0, 0, 0], index: [0] })

		await run(exp.exportAsOBJ(mesh, 'triangle'))

		expect(mockObjParse).toHaveBeenCalledTimes(1)
		expect(blobCapture.length).toBe(1)
		const blob = blobCapture[0]
		expect(blob.type).toBe('model/obj')
		expect(blob.size).toBe(mockObjText.length)
	})

	it('exportAsOBJ forwards a multi-material mesh without flattening it', async () => {
		const exp = useExport()
		const matA = { name: 'red' }
		const matB = { name: 'blue' }
		const mesh = fakeMesh({
			positions: new Array(18).fill(0),
			index: [0, 1, 2, 3, 4, 5],
			material: [matA, matB],
		})
		mesh.geometry.addGroup(0, 3, 0)
		mesh.geometry.addGroup(3, 3, 1)

		await run(exp.exportAsOBJ(mesh, 'multi'))

		// The composable must hand the mesh to OBJExporter untouched — the
		// material array and geometry groups are what OBJExporter relies on
		// to emit per-group `usemtl` directives.
		const [parsedObject] = mockObjParse.mock.calls[0]
		expect(parsedObject).toBe(mesh)
		expect(Array.isArray(parsedObject.material)).toBe(true)
		expect(parsedObject.material).toHaveLength(2)
		expect(parsedObject.geometry.groups).toHaveLength(2)
	})

	it('exportAsGLB wraps the callback result in a model/gltf-binary blob', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: [0, 0, 0], index: [0] })

		await run(exp.exportAsGLB(mesh, 'triangle'))

		expect(mockGltfParse).toHaveBeenCalledTimes(1)
		expect(blobCapture.length).toBe(1)
		const blob = blobCapture[0]
		expect(blob.type).toBe('model/gltf-binary')
		expect(blob.size).toBe(mockGlbBytes.byteLength)
	})

	it('exportAsPLY asks for binary PLY, passing the options where parse reads them', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })

		await run(exp.exportAsPLY(mesh, 'scan'))

		// parse(object, onDone, options) — options second would be taken for onDone
		expect(mockPlyParse).toHaveBeenCalledWith(expect.any(Object), null, { binary: true, littleEndian: true })
		const walked = []
		mockPlyParse.mock.calls[0][0].traverse((child) => walked.push(child))
		expect(walked).toEqual([mesh])
		expect(blobCapture).toHaveLength(1)
		expect(blobCapture[0].type).toBe('model/ply')
		expect(blobCapture[0].size).toBe(mockPlyBytes.byteLength)
	})

	it('exportAs3MF packages the model as model/3mf', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })

		await run(exp.exportAs3MF(mesh, 'part'))

		// An STL-like model by default: a scene unit is a millimetre
		expect(mockBuild3MF).toHaveBeenCalledWith(mesh, { millimetresPerUnit: 1, onProgress: expect.any(Function) })
		expect(blobCapture[0].type).toBe('model/3mf')
		expect(blobCapture[0].size).toBe(mock3mfBytes.byteLength)
	})

	it('exportAsUSDZ wraps the async result in a USDZ blob', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })

		await run(exp.exportAsUSDZ(mesh, 'ar'))

		// One viewer unit is a millimetre; three's USDZ declares a unit a metre
		const [[exported]] = mockUsdzParseAsync.mock.calls
		expect(exported.children).toEqual([mesh])
		expect(exported.scale.toArray()).toEqual([0.001, 0.001, 0.001])
		expect(exported.matrix.elements[0]).toBeCloseTo(0.001, 9)
		// The model itself is not moved out of the scene
		expect(mesh.parent).toBeUndefined()
		expect(blobCapture[0].type).toBe('model/vnd.usdz+zip')
		expect(blobCapture[0].size).toBe(mockUsdzBytes.byteLength)
	})

	it('reports a failed export and leaves the exporting flag down', async () => {
		const exp = useExport()
		// A mesh whose every triangle welding collapses passes the surface check
		mockBuild3MF.mockImplementationOnce(() => null)

		await expect(exp.exportAs3MF(fakeMesh({ positions: TRIANGLE }), 'x')).rejects.toMatchObject({ name: 'NothingToExportError', format: '3MF' })
		expect(exp.exporting.value).toBe(false)
		expect(exp.exportError.value).toMatch(/no triangle meshes/)
		expect(blobCapture).toHaveLength(0)
	})

	it('exportAs3MF passes on what a scene unit is', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })
		await run(exp.exportAs3MF(mesh, 'robot', { millimetresPerUnit: 1000 }))
		expect(mockBuild3MF).toHaveBeenCalledWith(mesh, { millimetresPerUnit: 1000, onProgress: expect.any(Function) })
	})

	it('exportAsUSDZ hands a model already in metres to the exporter as it is', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })
		await run(exp.exportAsUSDZ(mesh, 'robot', { millimetresPerUnit: 1000 }))
		expect(mockUsdzParseAsync).toHaveBeenCalledWith(mesh)
	})

	it.each([
		['exportAs3MF', '3MF'],
		['exportAsPLY', 'PLY'],
		['exportAsUSDZ', 'USDZ'],
	])('%s refuses a model with no surface before making a file', async (method, format) => {
		const exp = useExport()
		// A G-code toolpath: lines only
		const toolpath = fakeGroup([{ isLine: true, geometry: { attributes: { position: { count: 8 } } }, traverse(cb) { cb(this) } }])

		await expect(exp[method](toolpath, 'print')).rejects.toMatchObject({ name: 'NothingToExportError', format })
		expect(mockBuild3MF).not.toHaveBeenCalled()
		expect(mockPlyParse).not.toHaveBeenCalled()
		expect(mockUsdzParseAsync).not.toHaveBeenCalled()
		expect(blobCapture).toHaveLength(0)
		expect(exp.exporting.value).toBe(false)
	})

	it('exportAsPLY takes a point cloud, which PLY can hold', async () => {
		const exp = useExport()
		const cloud = { isPoints: true, geometry: { attributes: { position: { count: 1 } } }, matrixWorld: new Matrix4(), traverse(cb) { cb(this) } }
		await run(exp.exportAsPLY(cloud, 'scan'))
		expect(mockPlyParse).toHaveBeenCalled()
	})

	it('rejects each export when no object is provided', async () => {
		const exp = useExport()
		await expect(exp.exportAsSTL(null, 'x')).rejects.toThrow(/No object/)
		await expect(exp.exportAsOBJ(null, 'x')).rejects.toThrow(/No object/)
		await expect(exp.exportAsGLB(null, 'x')).rejects.toThrow(/No object/)
		await expect(exp.exportAsPLY(null, 'x')).rejects.toThrow(/No object/)
		await expect(exp.exportAs3MF(null, 'x')).rejects.toThrow(/No object/)
		await expect(exp.exportAsUSDZ(null, 'x')).rejects.toThrow(/No object/)
	})
})

/*
 * STL, OBJ and PLY are written in one synchronous call, so a render mode's stand-ins come
 * off for exactly that call and the viewer never shows the model without its shading.
 */
describe('useExport — handing the file to onFile instead of downloading it', () => {
	it('unpaced, STL, OBJ and GLB are written without the pauses that let their progress be read', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })
		const onFile = jest.fn(async () => {})
		const started = Date.now()

		await exp.exportAsSTL(mesh, 'part', { onFile, paced: false })
		await exp.exportAsOBJ(mesh, 'part', { onFile, paced: false })
		await exp.exportAsGLB(mesh, 'part', { onFile, paced: false })

		expect(onFile).toHaveBeenCalledTimes(3)
		// Paced, the three pause about 2.7 s between them; a slow runner still writes them in far less
		expect(Date.now() - started).toBeLessThan(1000)
	})

	it('gives every format\'s file and name to onFile, and downloads nothing', async () => {
		const exp = useExport()
		const mesh = fakeMesh({ positions: TRIANGLE })
		const given = []
		const onFile = jest.fn(async (blob, name) => { given.push([name, blob.type]) })

		await run(exp.exportAsSTL(mesh, 'part', { onFile }))
		await run(exp.exportAsOBJ(mesh, 'part', { onFile }))
		await run(exp.exportAsGLB(mesh, 'part', { onFile }))
		await run(exp.exportAsPLY(mesh, 'part', { onFile }))
		await run(exp.exportAs3MF(mesh, 'part', { millimetresPerUnit: 1, onFile }))
		await run(exp.exportAsUSDZ(mesh, 'part', { millimetresPerUnit: 1, onFile }))

		expect(given).toEqual([
			['part.stl', 'model/stl'],
			['part.obj', 'model/obj'],
			['part.glb', 'model/gltf-binary'],
			['part.ply', 'model/ply'],
			['part.3mf', 'model/3mf'],
			['part.usdz', 'model/vnd.usdz+zip'],
		])
		// No download link was made: createObjectURL is what a download needs
		expect(URL.createObjectURL).not.toHaveBeenCalled()
		expect(exp.exporting.value).toBe(false)
	})

	it('fails the export when onFile fails, with its error, and leaves the exporting flag down', async () => {
		const exp = useExport()
		const refused = Object.assign(new Error('Insufficient Storage'), { response: { status: 507 } })

		await expect(run(exp.exportAsSTL(fakeMesh({ positions: TRIANGLE }), 'part', { onFile: async () => { throw refused } }))).rejects.toBe(refused)
		await expect(run(exp.exportAs3MF(fakeMesh({ positions: TRIANGLE }), 'part', { onFile: async () => { throw refused } }))).rejects.toBe(refused)
		expect(exp.exporting.value).toBe(false)
	})
})

describe('useExport under a render mode', () => {
	const THREE = require('three')
	const { useRenderMode } = require('../../../src/composables/useRenderMode.js')

	it.each([
		['exportAsSTL', mockStlParse],
		['exportAsOBJ', mockObjParse],
		['exportAsPLY', mockPlyParse],
	])('%s writes the model\'s own materials and leaves the shading showing', async (method, parse) => {
		const own = new THREE.MeshStandardMaterial({ name: 'Steel' })
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(), own)
		const group = new THREE.Group()
		group.add(mesh)
		const rm = useRenderMode()
		rm.init(group)
		rm.setMode('clay')
		const standIn = mesh.material

		let seen = null
		parse.mockImplementationOnce(() => { seen = mesh.material; return method === 'exportAsOBJ' ? '' : new ArrayBuffer(8) })
		await run(useExport()[method](group, 'part'))

		expect(seen).toBe(own)
		expect(mesh.material).toBe(standIn)
	})
})

describe('exportAsPLY', () => {
	const THREE = require('three')
	const { PLYExporter: RealPLYExporter } = jest.requireActual('three/examples/jsm/exporters/PLYExporter.js')

	it('writes only what the viewer shows, like 3MF and USDZ', async () => {
		const group = new THREE.Group()
		const shownMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
		const hiddenMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))
		hiddenMesh.visible = false
		const hiddenGroup = new THREE.Group()
		hiddenGroup.visible = false
		hiddenGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)))
		group.add(shownMesh, hiddenMesh, hiddenGroup)
		group.updateMatrixWorld(true)

		let header = ''
		mockPlyParse.mockImplementationOnce((object, onDone, options) => {
			const ply = new RealPLYExporter().parse(object, null, { ...options, binary: false })
			header = ply.slice(0, ply.indexOf('end_header'))
			return ply
		})
		await run(useExport().exportAsPLY(group, 'scan'))

		// One box: 24 vertices, 12 faces
		expect(header).toContain('element vertex 24')
		expect(header).toContain('element face 12')
	})
})
