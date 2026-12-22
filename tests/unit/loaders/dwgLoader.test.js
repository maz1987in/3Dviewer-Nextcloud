/**
 * @jest-environment jsdom
 *
 * The DWG loader: a DWG becomes DXF through LibreDWG (src/drawings/libredwg.js, run for real
 * in tests/unit/drawings/dwg.test.js) and is then drawn as a DXF is; what it says of a file
 * that can't be converted names DWG.
 */
import fs from 'node:fs'
import path from 'node:path'
import { TextDecoder, TextEncoder } from 'node:util'
import { isFlatDrawing } from '../../../src/drawings/drawing.js'
import { ERROR_TYPES } from '../../../src/utils/error-handler.js'
import DwgLoader from '../../../src/loaders/types/dwg.js'
import { dwgToDxf } from '../../../src/drawings/libredwg.js'

jest.mock('../../../src/drawings/libredwg.js', () => ({ dwgToDxf: jest.fn() }))
jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))
Object.assign(globalThis, { TextDecoder, TextEncoder })

const bytes = (file) => new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../..', file)))

beforeEach(() => {
	jest.spyOn(console, 'log').mockImplementation(() => {})
	globalThis.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes('node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf').buffer }))
	dwgToDxf.mockReset()
})
afterEach(() => {
	console.log.mockRestore()
	delete globalThis.fetch
})

test('is the loader for .dwg', () => {
	expect(new DwgLoader().supportedExtensions).toEqual(['dwg'])
})

test('hands the file to LibreDWG and draws the DXF it gives, with its layers as parts', async () => {
	const dwg = bytes('tests/fixtures/drawings/sample_2018.dwg').buffer
	dwgToDxf.mockResolvedValue(bytes('tests/fixtures/drawings/sample_2018.dxf'))

	const { object3D } = await new DwgLoader().loadModel(dwg, {})

	expect(dwgToDxf).toHaveBeenCalledWith(dwg)
	expect(isFlatDrawing(object3D)).toBe(true)
	const names = []
	object3D.traverse((child) => names.push(child.name))
	expect(names).toEqual(expect.arrayContaining(['0', 'Tavolo 1']))
})

test('a file LibreDWG can\'t convert, and one with nothing to draw, say so of a DWG', async () => {
	const load = () => new DwgLoader().loadModel(new ArrayBuffer(8), {}).catch((error) => error)

	dwgToDxf.mockRejectedValueOnce(new Error('LibreDWG couldn\'t read it (error 2048)'))
	const damaged = await load()
	dwgToDxf.mockResolvedValueOnce(new TextEncoder().encode('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n'))
	const empty = await load()

	expect(damaged.message).toBe('This DWG file couldn\'t be read. It may be damaged or incomplete.')
	expect(String(damaged.cause?.message ?? damaged.cause)).toContain('2048')
	expect(empty.message).toBe('No geometry was found in this DWG file.')
})

test('a file too large for LibreDWG\'s memory says the model is too large', async () => {
	dwgToDxf.mockRejectedValueOnce(new Error('LibreDWG ran out of memory (error 8192)'))

	const error = await new DwgLoader().loadModel(new ArrayBuffer(8), {}).catch((e) => e)

	expect(error.type ?? error.errorType).toBe(ERROR_TYPES.MEMORY)
})

test('LibreDWG that can\'t be fetched is passed on as it is, so it isn\'t taken for a damaged file', async () => {
	const failed = new TypeError('Failed to fetch /apps/threedviewer/libredwg/libredwg-web.wasm (404)')
	dwgToDxf.mockRejectedValueOnce(failed)

	const error = await new DwgLoader().loadModel(new ArrayBuffer(8), {}).catch((e) => e)

	expect(error).toBe(failed)
})

test('a chunk that can\'t be imported is passed on as it is', async () => {
	jest.resetModules()
	jest.doMock('../../../src/drawings/libredwg.js', () => {
		throw new TypeError('Failed to fetch dynamically imported module: libredwg-x.chunk.mjs')
	})
	const { default: Fresh } = await import('../../../src/loaders/types/dwg.js')

	const error = await new Fresh().loadModel(new ArrayBuffer(8), {}).catch((e) => e)

	expect(error.message).toMatch(/dynamically imported module/)
})
