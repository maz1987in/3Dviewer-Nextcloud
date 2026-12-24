import { Box3, Vector3 } from 'three'

const mockRun = jest.fn()
jest.mock('../../../src/openscad/runDesign.js', () => ({ runDesign: (...args) => mockRun(...args) }))
jest.mock('@nextcloud/l10n', () => ({ translate: (app, text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, key) => vars[key]) }))

import ScadLoader, { redrawDesign } from '../../../src/loaders/types/scad.js'
import { designOf, reportOf } from '../../../src/openscad/designs.js'
import { isModelError } from '../../../src/utils/error-handler.js'

const triangle = (size) => new Float32Array([0, 0, 0, size, 0, 0, 0, size, 0])
const drawn = (more = {}) => ({ solid: [{ color: [255, 0, 0], positions: triangle(2) }], flat: null, missing: [], problems: [], parameters: [{ name: 'n', group: 'Parameters', type: 'number', initial: 1 }], assets: {}, ...more })
const design = new TextEncoder().encode('cube(n);').buffer
const load = (context = {}) => new ScadLoader().loadModel(design, { fileName: 'folder/box.scad', ...context })

beforeEach(() => mockRun.mockReset().mockResolvedValue(drawn()))

it('draws a design with the files it names, and keeps it with the model', async () => {
	const part = { name: 'a.scad', _relativePath: 'lib/a.scad', arrayBuffer: async () => new Uint8Array([1]).buffer }
	const { object3D, missingFiles } = await load({ additionalFiles: [part] })
	const [job] = mockRun.mock.calls[0]
	expect(job).toMatchObject({ name: 'box.scad', settings: [], describe: true })
	expect(job.files.map(({ path }) => path)).toEqual(['box.scad', 'lib/a.scad'])
	expect(missingFiles).toEqual([])
	expect(object3D.children[0].material.color.getHex()).toBe(0xff0000)
	expect(designOf(object3D).parameters).toHaveLength(1)
	// Not on the model, where an export would write it
	expect(object3D.userData).toEqual({})
})

it('draws it again with other settings, without asking for them again', async () => {
	const { object3D } = await load()
	mockRun.mockResolvedValue(drawn({ solid: [{ color: [1, 2, 3, 102], positions: triangle(8) }], parameters: null }))
	const controller = new AbortController()
	const again = await redrawDesign(designOf(object3D), { n: 4 }, controller)
	expect(mockRun.mock.calls[1]).toEqual([expect.objectContaining({ settings: ['n=4'], describe: false }), expect.objectContaining({ signal: controller.signal })])
	expect(new Box3().setFromObject(again).getSize(new Vector3()).x).toBe(8)
	expect(again.children[0].material).toMatchObject({ transparent: true, opacity: 0.4 })
	expect(designOf(again)).toBe(designOf(object3D))
})

it('keeps what OpenSCAD reported with the model, for each drawing its own', async () => {
	mockRun.mockResolvedValue(drawn({ missing: ['gone.stl'], problems: ['Ignoring unknown module \'lid\' in file box.scad, line 1'] }))
	const { object3D } = await load()
	expect(reportOf(object3D)).toEqual({ missing: ['gone.stl'], problems: ['Ignoring unknown module \'lid\' in file box.scad, line 1'] })
	expect(object3D.userData).toEqual({})
	mockRun.mockResolvedValue(drawn({ problems: [] }))
	expect(reportOf(await redrawDesign(designOf(object3D), { n: 4 }, new AbortController()))).toEqual({ missing: [], problems: [] })
})

it('says what is missing, and makes no thumbnail without it', async () => {
	mockRun.mockResolvedValue(drawn({ missing: ['gone.stl'] }))
	expect((await load()).missingFiles).toEqual(['gone.stl'])
	await expect(load({ thumbnail: true })).rejects.toMatchObject({ message: 'Missing files: gone.stl', missingFiles: ['gone.stl'] })
})

it.each(['empty', 'design'])('a thumbnail that fails for a file that is missing says which, not that it is the design (%s)', async (kind) => {
	// What the design draws is in the missing file, or an assert() stops it without
	mockRun.mockRejectedValue(Object.assign(new Error('Nothing to draw'), { kind, missing: ['parts/part.scad'] }))

	await expect(load({ thumbnail: true })).rejects.toMatchObject({ missingFiles: ['parts/part.scad'] })
	expect(isModelError(await load().catch((error) => error))).toBe(true)
})

it.each([
	['design', 'Parser error in line 2', 'OpenSCAD could not draw this design: Parser error in line 2'],
	['depth', 'Maximum call stack', 'This design calls itself too many times to be drawn in a browser.'],
	['download', '404', 'Network error. Please check your connection and try again.'],
])('words a failure: %s', async (kind, message, words) => {
	mockRun.mockRejectedValue(Object.assign(new Error(message), { kind }))
	const error = await load().catch((caught) => caught)
	expect(isModelError(error)).toBe(true)
	expect(error.message).toBe(words)
})

it('passes a cancelled drawing on as it is', async () => {
	mockRun.mockRejectedValue(new DOMException('Aborted', 'AbortError'))
	await expect(load()).rejects.toMatchObject({ name: 'AbortError' })
})
