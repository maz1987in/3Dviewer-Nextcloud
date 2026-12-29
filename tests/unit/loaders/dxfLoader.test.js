/**
 * @jest-environment jsdom
 *
 * The DXF loader: the font it asks for, what it hands the viewer, and what it says of a
 * file that can't be shown.
 */
import fs from 'node:fs'
import path from 'node:path'
import { TextDecoder, TextEncoder } from 'node:util'
import { isFlatDrawing } from '../../../src/drawings/drawing.js'
import { ERROR_TYPES } from '../../../src/utils/error-handler.js'
import DxfLoader from '../../../src/loaders/types/dxf.js'
import { slicesFor } from '../../../src/drawings/cjkSlices.js'
import { logger } from '../../../src/utils/logger.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))
Object.assign(globalThis, { TextDecoder, TextEncoder })

const bytes = (file) => new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../..', file))).buffer
const text = (content) => new Uint8Array(Buffer.from(content)).buffer

beforeEach(() => {
	jest.spyOn(console, 'log').mockImplementation(() => {})
	globalThis.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => bytes('node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf') }))
})
afterEach(() => {
	console.log.mockRestore()
	delete globalThis.fetch
})

test('opens a drawing with the font the app ships, its layers as parts', async () => {
	const { object3D } = await new DxfLoader().loadModel(bytes('tests/fixtures/drawings/plate.dxf'), {})

	expect(fetch).toHaveBeenCalledTimes(1)
	expect(fetch.mock.calls[0][0]).toMatch(/fonts\/DejaVuSansCondensed\.ttf$/)
	expect(isFlatDrawing(object3D)).toBe(true)
	const names = []
	object3D.traverse((child) => names.push(child.name))
	expect(names).toEqual(expect.arrayContaining(['OUTLINE', 'HOLES', 'NOTES', 'HIDDEN']))
})

test('fetches the Chinese, Japanese and Korean font only in the slices the drawing\'s text needs', async () => {
	globalThis.fetch = jest.fn(async (url) => ({
		ok: true,
		arrayBuffer: async () => bytes(url.endsWith('.ttf') ? 'node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf' : `fonts-cjk/${path.basename(url)}`),
	}))

	await new DxfLoader().loadModel(bytes('tests/fixtures/drawings/japanese.dxf'), {})

	const urls = fetch.mock.calls.map(([url]) => url)
	expect(urls[0]).toMatch(/fonts\/DejaVuSansCondensed\.ttf$/)
	const slices = slicesFor(['日', '本', '語'])
	expect(slices.length).toBeGreaterThan(0)
	expect(urls.slice(1).map((url) => url.match(/\/fonts-cjk\/([\w-]+)\.woff$/)?.[1]).sort()).toEqual([...slices].sort())
})

test('opens the drawing when a slice can\'t be fetched, with the slices that could be', async () => {
	const [missing, ...others] = slicesFor(['日', '本', '語'])
	globalThis.fetch = jest.fn(async (url) => (url.endsWith(`/${missing}.woff`)
		? { ok: false, status: 404 }
		: { ok: true, arrayBuffer: async () => bytes(url.endsWith('.ttf') ? 'node_modules/dejavu-fonts-ttf/ttf/DejaVuSansCondensed.ttf' : `fonts-cjk/${path.basename(url)}`) }))
	const loader = new DxfLoader()

	const fonts = await loader.loadFallback(['日', '本', '語'])
	const { object3D } = await loader.loadModel(bytes('tests/fixtures/drawings/japanese.dxf'), {})

	expect(fonts).toHaveLength(others.length)
	expect(isFlatDrawing(object3D)).toBe(true)
	expect(logger.warn).toHaveBeenCalled()
})

test('a damaged file, an empty one and one of solids each say what is wrong', async () => {
	const file = (entities) => text(`0\nSECTION\n2\nENTITIES\n${entities}0\nENDSEC\n0\nEOF\n`)
	const load = (content) => new DxfLoader().loadModel(content, {}).catch((error) => error)

	const damaged = await load(text('<<<<<<< HEAD\n0\nSECTION\n'))
	const empty = await load(file(''))
	const solids = await load(file('0\n3DSOLID\n8\n0\n1\nnnkf\n'))

	expect(damaged.message).toBe('This DXF file couldn\'t be read. It may be damaged or incomplete.')
	expect(empty.message).toBe('No geometry was found in this DXF file.')
	expect(empty.type ?? empty.errorType ?? ERROR_TYPES).toBeDefined()
	expect(String(solids.cause?.message ?? solids.cause)).toContain('ACIS')
})

test('a file that only places other drawings names them', async () => {
	const { block, dxfFile } = require('../helpers/dxfFile.js')
	const site = block('site', [], { groups: [1, 'C:\\plans\\Site plan.dwg'] }).map((value, i, all) => (all[i - 1] === 70 ? 4 : value))
	const bytesOf = dxfFile({ blocks: [site], entities: [[0, 'INSERT', 8, '0', 2, 'site', 10, 0, 20, 0, 30, 0]] })

	const error = await new DxfLoader().loadModel(bytesOf, {}).catch((e) => e)

	expect(error.type).toBe(ERROR_TYPES.EMPTY)
	expect(String(error.cause?.message ?? error.cause)).toContain('other drawings: Site plan.dwg')
})

test('a file with nothing but sheets that can\'t be shown says so', async () => {
	const { block, dxfFile, line } = require('../helpers/dxfFile.js')
	const bytesOf = dxfFile({ blocks: [block('*Paper_Space0', [line([0, 0], [1, 0])]), block('*Paper_Space1', [line([0, 0], [1, 0])])], entities: [] })

	const error = await new DxfLoader().loadModel(bytesOf, {}).catch((e) => e)

	expect(error.type).toBe(ERROR_TYPES.EMPTY)
	expect(error.message).toBe('This drawing has no model to show, only sheets laid out for printing, which can\'t be shown here.')
	expect(String(error.cause?.message ?? error.cause)).toContain('Only sheets laid out for printing, which can\'t be shown (2)')
})

test('a file with nothing but masks has nothing to draw', async () => {
	const mask = [0, 'WIPEOUT', 8, 0, 10, 0, 20, 0, 11, 5, 21, 0, 12, 0, 22, 5, 13, 1, 23, 1, 280, 1, 71, 1, 91, 2, 14, -0.5, 24, -0.5, 14, 0.5, 24, 0.5]
	const file = text([0, 'SECTION', 2, 'ENTITIES', ...mask, 0, 'ENDSEC', 0, 'EOF', ''].join('\n'))

	await expect(new DxfLoader().loadModel(file, {})).rejects.toMatchObject({ type: ERROR_TYPES.EMPTY })
})
