/**
 * @jest-environment jsdom
 *
 * Why a model did not open, as the loaders say it: each error carries the kind that picks
 * the error box's headline and suggestions, a message in the viewer's language, and the
 * loader's original English text as its cause, for the console.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { downloadError, ERROR_TYPES, modelError, noGeometry, unreadable } from '../../../src/utils/error-handler.js'
import { buildGroupFromOccResult } from '../../../src/loaders/occt-runtime.js'
import AmfLoader from '../../../src/loaders/types/amf.js'
import DaeLoader from '../../../src/loaders/types/dae.js'
import DotbimLoader from '../../../src/loaders/types/dotbim.js'
import FbxLoader from '../../../src/loaders/types/fbx.js'
import FcstdLoader from '../../../src/loaders/types/fcstd.js'
import { GltfLoader } from '../../../src/loaders/types/gltf.js'
import GCodeLoader from '../../../src/loaders/types/gcode.js'
import IfcLoader from '../../../src/loaders/types/ifc.js'
import ObjLoader from '../../../src/loaders/types/obj.js'
import OffLoader from '../../../src/loaders/types/off.js'
import PlyLoader from '../../../src/loaders/types/ply.js'
import StlLoader from '../../../src/loaders/types/stl.js'
import ThreeDSLoader from '../../../src/loaders/types/threeDS.js'
import { ThreeMfLoader as ThreeMFLoader } from '../../../src/loaders/types/threeMF.js'
import UsdzLoader from '../../../src/loaders/types/usdz.js'
import VrmlLoader from '../../../src/loaders/types/vrml.js'
import X3dLoader from '../../../src/loaders/types/x3d.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const mockCreateIfcApi = jest.fn()
jest.mock('../../../src/loaders/ifcRuntime.js', () => ({ createIfcApi: () => mockCreateIfcApi() }))

const EMPTY = (format) => `No geometry was found in this ${format} file.`
const UNREADABLE = (format) => `This ${format} file couldn't be read. It may be damaged or incomplete.`

/**
 * What loading these bytes with this loader throws.
 *
 * @param {Function} Loader - The loader's class
 * @param {string|Uint8Array} content - The file
 * @return {Promise<Error>}
 */
async function thrownBy(Loader, content) {
	const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
	const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
	try {
		await new Loader().loadModel(buffer, { THREE, fileId: 1, filename: 'model', additionalFiles: [] })
	} catch (error) {
		return error
	}
	throw new Error('it loaded')
}

describe('the errors themselves', () => {
	it('keeps the loader\'s own words as the cause', () => {
		const error = noGeometry('STL', 'No valid geometry found in STL file')

		expect(error.type).toBe(ERROR_TYPES.EMPTY)
		expect(error.message).toBe(EMPTY('STL'))
		expect(error.cause).toBeInstanceOf(Error)
		expect(error.cause.message).toBe('No valid geometry found in STL file')
	})

	it('keeps an error given as the cause as it is', () => {
		const cause = new SyntaxError('Unexpected token')
		const error = unreadable('OFF', cause)

		expect(error.type).toBe(ERROR_TYPES.PARSING)
		expect(error.message).toBe(UNREADABLE('OFF'))
		expect(error.cause).toBe(cause)
	})

	it('takes any kind with a message already in the viewer\'s language', () => {
		const error = modelError(ERROR_TYPES.FORMAT, 'Binary OFF files can\'t be opened here. Save the model as a text OFF file.')

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.cause).toBeUndefined()
	})

	it.each([
		[404, ERROR_TYPES.NOT_FOUND, 'This file could not be found.'],
		[403, ERROR_TYPES.PERMISSION, 'You do not have permission to access this file.'],
		[401, ERROR_TYPES.PERMISSION, 'Authentication required. Please log in again.'],
	])('says what a %i for the model itself means', (status, type, message) => {
		const error = downloadError(status, 'Failed to fetch model: Not Found')

		expect(error.type).toBe(type)
		expect(error.message).toBe(message)
		expect(error.cause.message).toBe('Failed to fetch model: Not Found')
	})

	it('leaves any other status to the server\'s own words', () => {
		const error = downloadError(500, 'Internal Server Error')

		expect(error.type).toBeUndefined()
		expect(error.message).toBe('Internal Server Error')
	})
})

describe('a file with no geometry', () => {
	it.each([
		// A binary STL's 80-byte header and a count of no triangles
		['STL', StlLoader, new Uint8Array(84)],
		['PLY', PlyLoader, 'ply\nformat ascii 1.0\nelement vertex 0\nend_header\n'],
		['PLY', PlyLoader, 'version https://git-lfs.github.com/spec/v1\nsize 12345\n'],
		['OBJ', ObjLoader, '# nothing but a comment\n'],
		['OBJ', ObjLoader, '   \n'],
		['OFF', OffLoader, 'OFF\n0 0 0\n'],
		['OFF', OffLoader, 'OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n2 0 1\n'],
		['X3D', X3dLoader, '<X3D><Scene></Scene></X3D>'],
		['X3D', X3dLoader, '<X3D></X3D>'],
		['dotbim', DotbimLoader, '{"meshes":[],"elements":[]}'],
		['G-code', GCodeLoader, ''],
		['G-code', GCodeLoader, '; a comment, and no moves\nM104 S200\n'],
		['AMF', AmfLoader, '<?xml version="1.0"?><amf unit="millimeter"></amf>'],
		['3MF', ThreeMFLoader, new Uint8Array(0)],
		['DAE', DaeLoader, '<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><up_axis>Y_UP</up_axis></asset>'
			+ '<library_visual_scenes><visual_scene id="s"/></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>'],
	])('%s: says no geometry was found', async (format, Loader, content) => {
		const error = await thrownBy(Loader, content)

		expect(error.type).toBe(ERROR_TYPES.EMPTY)
		expect(error.message).toBe(EMPTY(format))
		expect(error.cause).toBeDefined()
	})

	it.each([['STEP'], ['IGES'], ['BREP']])('%s: says no geometry was found when OCCT gives no meshes', (format) => {
		expect(() => buildGroupFromOccResult({ success: true, meshes: [] }, 'Loader', format)).toThrow(expect.objectContaining({
			type: ERROR_TYPES.EMPTY,
			message: EMPTY(format),
		}))
	})
})

describe('a file that cannot be read', () => {
	it.each([
		// Shorter than a binary STL's header
		['STL', StlLoader, 'solid x\n'],
		['OFF', OffLoader, 'this is not an OFF file\n'],
		['OFF', OffLoader, 'OFF\n3 1 0\n0 0 0\n1 0 0\nx 1 0\n3 0 1 2\n'],
		['OFF', OffLoader, 'OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 9\n'],
		['dotbim', DotbimLoader, 'not json at all'],
		['dotbim', DotbimLoader, '{}'],
		['X3D', X3dLoader, '<X3D><Scene>'],
		['3MF', ThreeMFLoader, 'not a zip archive'],
		['VRML', VrmlLoader, 'not a VRML file'],
		// Names VRML, and is not
		['VRML', VrmlLoader, '#VRML V2.0 utf8\nShape { geometry IndexedFaceSet { coord Coordinate { point [ 0 0 0, 1 0'],
		['DAE', DaeLoader, 'not an XML file'],
		['DAE', DaeLoader, '<?xml version="1.0"?><notcollada/>'],
		['AMF', AmfLoader, 'not an AMF file'],
		['FBX', FbxLoader, 'not an FBX file'],
		['3DS', ThreeDSLoader, ''],
		['FCStd', FcstdLoader, 'not a zip archive'],
		// Starts as the package does, and ends there
		['USDZ', UsdzLoader, 'PK\x03\x04\x0a\x00\x00\x00'],
	])('%s: says it could not be read', async (format, Loader, content) => {
		const error = await thrownBy(Loader, content)

		expect(error.type).toBe(ERROR_TYPES.PARSING)
		expect(error.message).toBe(UNREADABLE(format))
		expect(error.cause).toBeDefined()
	})

	it.each([['STEP'], ['IGES'], ['BREP']])('%s: says it could not be read when OCCT fails to import it', (format) => {
		expect(() => buildGroupFromOccResult({ success: false }, 'Loader', format)).toThrow(expect.objectContaining({
			type: ERROR_TYPES.PARSING,
			message: UNREADABLE(format),
		}))
	})
})

describe('IFC', () => {
	const api = (more) => ({ OpenModel: () => 0, CloseModel: jest.fn(), StreamAllMeshes: () => {}, ...more })

	it.each([
		['opening it fails', { OpenModel: () => { throw new TypeError('Cannot read properties of undefined (reading \'arguments\')') } }],
		['its shapes can\'t be made', { StreamAllMeshes: () => { throw new Error('Passing a number "-1" from JS side to C/C++ side') } }],
	])('says it could not be read when %s', async (_when, more) => {
		mockCreateIfcApi.mockResolvedValue(api(more))
		const error = await thrownBy(IfcLoader, 'not an IFC file')

		expect(error.type).toBe(ERROR_TYPES.PARSING)
		expect(error.message).toBe(UNREADABLE('IFC'))
		expect(error.cause).toBeDefined()
	})

	it('says there is nothing to draw when it has no shapes, and lets go of the model', async () => {
		const empty = api()
		mockCreateIfcApi.mockResolvedValue(empty)

		expect(await thrownBy(IfcLoader, 'ISO-10303-21;')).toMatchObject({ type: ERROR_TYPES.EMPTY, message: EMPTY('IFC') })
		expect(empty.CloseModel).toHaveBeenCalledWith(0)
	})

	it('keeps a reader that did not start as it is: the file is not at fault', async () => {
		const blocked = new Error('WebAssembly is blocked')
		mockCreateIfcApi.mockRejectedValue(blocked)

		expect(await thrownBy(IfcLoader, 'ISO-10303-21;')).toBe(blocked)
	})
})

describe('glTF', () => {
	/**
	 * What parsing these contents rejects with.
	 *
	 * @param {string|ArrayBuffer} content - The file
	 * @param {string} extension - gltf or glb
	 * @param {object} [parser] - Stands in for three's GLTFLoader
	 * @return {Promise<Error>}
	 */
	async function rejectedBy(content, extension, parser) {
		const loader = new GltfLoader()
		loader.loader = parser ?? new GLTFLoader()
		return loader.parseModel(content, extension).then(() => { throw new Error('it parsed') }, (error) => error)
	}

	it('a damaged .gltf: says it could not be read', async () => {
		const error = await rejectedBy('{"asset": {"version": "2.0"', 'gltf')

		expect(error.type).toBe(ERROR_TYPES.PARSING)
		expect(error.message).toBe(UNREADABLE('glTF'))
		expect(error.cause).toBeDefined()
	})

	it('a damaged .glb: says it could not be read', async () => {
		const error = await rejectedBy(new TextEncoder().encode('glTF but not really').buffer, 'glb')

		expect(error.type).toBe(ERROR_TYPES.PARSING)
		expect(error.message).toBe(UNREADABLE('GLB'))
	})

	it('a damaged .glb, made over into a .gltf for the viewer in Files: says it could not be read', () => {
		// The header names 64 bytes, and the JSON chunk is not JSON
		const bytes = new Uint8Array(64)
		const view = new DataView(bytes.buffer)
		view.setUint32(0, 0x46546C67, true)
		view.setUint32(4, 2, true)
		view.setUint32(8, 64, true)
		view.setUint32(12, 8, true)
		view.setUint32(16, 0x4E4F534A, true)
		bytes.set(new TextEncoder().encode('{nope :('), 20)

		expect(() => new GltfLoader().embedGlbImages(bytes.buffer)).toThrow(expect.objectContaining({
			type: ERROR_TYPES.PARSING,
			message: UNREADABLE('GLB'),
		}))
	})

	it('a .gltf with no asset version: says it could not be read, not that it is glTF 1.0', async () => {
		const error = await rejectedBy('{"scenes": []}', 'gltf')

		expect(error.type).toBe(ERROR_TYPES.PARSING)
	})

	it('glTF 1.0: says to save it as glTF 2.0', async () => {
		const error = await rejectedBy('{"asset": {"version": "1.0"}}', 'gltf')

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.message).toBe('glTF 1.0 files can\'t be opened here. Save the model as glTF 2.0 from Blender or another 3D tool.')
	})

	it('a file it names that could not be fetched: keeps three\'s words, as it is not the model that is damaged', async () => {
		const missing = new Error('THREE.GLTFLoader: Failed to load buffer "model.bin".')
		const error = await rejectedBy('{}', 'gltf', { parse: (content, path, onLoad, onError) => onError(missing) })

		expect(error).toBe(missing)
	})
})

describe('FBX', () => {
	const VERSION = 'This FBX file is in a version the viewer can\'t open. Save the model as FBX 7.0 or later, or as glTF, from Blender or another 3D tool.'

	it('an FBX older than the viewer reads: says to save it as FBX 7.0 or glTF', async () => {
		const error = await thrownBy(FbxLoader, '; FBX 6.0.0 project file\nFBXHeaderExtension:  {\n\tFBXVersion: 6000\n}\n')

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.message).toBe(VERSION)
	})

	it('FBX 6.1 that still does not parse: says to save it as FBX 7.0 or glTF', async () => {
		const loader = new FbxLoader()
		loader.loadFbxStandard = jest.fn().mockRejectedValue(new TypeError('Cannot read properties of undefined (reading \'name\')'))

		await expect(loader.loadFbx61(new TextEncoder().encode('FBXVersion: 6100').buffer, {}))
			.rejects.toMatchObject({ type: ERROR_TYPES.FORMAT, message: VERSION })
	})

	it('FBX 6.1 with no geometry: says so, rather than that the version is not read', async () => {
		const loader = new FbxLoader()
		loader.loadFbxStandard = jest.fn().mockRejectedValue(noGeometry('FBX'))

		await expect(loader.loadFbx61(new TextEncoder().encode('FBXVersion: 6100').buffer, {}))
			.rejects.toMatchObject({ type: ERROR_TYPES.EMPTY, message: EMPTY('FBX') })
	})
})

describe('a variant the viewer does not read', () => {
	it('binary OFF: says to save it as text', async () => {
		const error = await thrownBy(OffLoader, 'OFF BINARY\n')

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.message).toBe('Binary OFF files can\'t be opened here. Save the model as a text OFF file.')
	})

	it('binary G-code: says to export plain G-code', async () => {
		// Prusa's binary G-code, "GCDE", with a G-code block compressed in a way there is none of
		const error = await thrownBy(GCodeLoader, new Uint8Array([0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0, 0, 0, 1, 0, 99, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]))

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.message).toBe('Binary G-code can\'t be opened here. Export plain .gcode from your slicer.')
	})
})
