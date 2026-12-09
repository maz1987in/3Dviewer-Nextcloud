/**
 * @jest-environment jsdom
 *
 * Why a model did not open, as the loaders say it: each error carries the kind that picks
 * the error box's headline and suggestions, a message in the viewer's language, and the
 * loader's original English text as its cause, for the console.
 */
import * as THREE from 'three'
import { downloadError, ERROR_TYPES, modelError, noGeometry, unreadable } from '../../../src/utils/error-handler.js'
import { buildGroupFromOccResult } from '../../../src/loaders/occt-runtime.js'
import AmfLoader from '../../../src/loaders/types/amf.js'
import DotbimLoader from '../../../src/loaders/types/dotbim.js'
import GCodeLoader from '../../../src/loaders/types/gcode.js'
import ObjLoader from '../../../src/loaders/types/obj.js'
import OffLoader from '../../../src/loaders/types/off.js'
import PlyLoader from '../../../src/loaders/types/ply.js'
import StlLoader from '../../../src/loaders/types/stl.js'
import { ThreeMfLoader as ThreeMFLoader } from '../../../src/loaders/types/threeMF.js'
import VrmlLoader from '../../../src/loaders/types/vrml.js'
import X3dLoader from '../../../src/loaders/types/x3d.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const EMPTY = (format) => `No geometry was found in this ${format} file.`
const UNREADABLE = (format) => `This ${format} file could not be read. It may be damaged or incomplete.`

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
		['OBJ', ObjLoader, '# nothing but a comment\n'],
		['OBJ', ObjLoader, '   \n'],
		['OFF', OffLoader, 'OFF\n0 0 0\n'],
		['X3D', X3dLoader, '<X3D><Scene></Scene></X3D>'],
		['X3D', X3dLoader, '<X3D></X3D>'],
		['dotbim', DotbimLoader, '{"meshes":[],"elements":[]}'],
		['G-code', GCodeLoader, ''],
		['G-code', GCodeLoader, '; a comment, and no moves\nM104 S200\n'],
		['AMF', AmfLoader, '<?xml version="1.0"?><amf unit="millimeter"></amf>'],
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
		['OFF', OffLoader, 'OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n2 0 1\n'],
		['dotbim', DotbimLoader, 'not json at all'],
		['dotbim', DotbimLoader, '{}'],
		['X3D', X3dLoader, '<X3D><Scene>'],
		['3MF', ThreeMFLoader, 'not a zip archive'],
		['VRML', VrmlLoader, 'not a VRML file'],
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

describe('a variant the viewer does not read', () => {
	it('binary OFF: says to save it as text', async () => {
		const error = await thrownBy(OffLoader, 'OFF BINARY\n')

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.message).toBe('Binary OFF files can\'t be opened here. Save the model as a text OFF file.')
	})

	it('binary G-code: says to export plain G-code', async () => {
		// Prusa's binary G-code starts with "GCDE"
		const error = await thrownBy(GCodeLoader, new Uint8Array([0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0, 0, 0, 0, 0]))

		expect(error.type).toBe(ERROR_TYPES.FORMAT)
		expect(error.message).toBe('Binary G-code can\'t be opened here. Export plain .gcode from your slicer.')
	})
})
