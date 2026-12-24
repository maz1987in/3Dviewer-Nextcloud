/**
 * What the viewer tells of what OpenSCAD said while it drew a design. The engine is a stand-in
 * that says and writes what a real run did (openscad/, run in Node).
 */
const mockEngine = jest.fn()
jest.mock('../../../openscad/openscad.js', () => ({ __esModule: true, default: (options) => mockEngine(options) }))

import { drawDesign } from '../../../src/openscad/drawDesign.js'
import { ENGINE } from '../../../src/openscad/limits.js'

const TRIANGLE = 'OFF\n3 1 0\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n'

/** Has the engine say these lines and write a triangle, whatever it is given. */
function engineSays(...log) {
	mockEngine.mockImplementation(async ({ printErr, instantiateWasm }) => {
		await new Promise((resolve) => instantiateWasm({}, resolve))
		return {
			FS: {
				mkdirTree: () => {},
				writeFile: () => {},
				analyzePath: () => ({ exists: true }),
				readFile: () => new TextEncoder().encode(TRIANGLE),
			},
			callMain: () => ['Could not initialize localization (application path is \'/\').', ...log, 'Geometries in cache: 1'].forEach((line) => printErr(line)),
		}
	})
}
const draw = (path = 'd.scad') => drawDesign({ name: 'd.scad', files: [{ path, bytes: new TextEncoder().encode('cube(1);') }], assets: { [ENGINE]: {} } })

beforeEach(() => {
	jest.spyOn(WebAssembly, 'instantiate').mockResolvedValue({ exports: { bc: () => 0, ec: () => {} } })
})
afterEach(() => jest.restoreAllMocks())

it('passes on what OpenSCAD left out or could not read, each once and with the design\'s own paths', async () => {
	engineSays(
		'WARNING: Ignoring unknown module \'rounded_lid\' in file /design/d.scad, line 1',
		'WARNING: Ignoring unknown variable "heigth" in file /design/d.scad, line 2',
		'WARNING: Ignoring unknown variable "heigth" in file /design/d.scad, line 2',
		'ERROR: Children of rotate_extrude() may not lie across the Y axis (Range of X coords for all children [-2.00 : 4.00])',
		'WARNING: Too many unnamed arguments supplied in file /libraries/MCAD/boxes.scad, line 9',
	)
	expect((await draw()).problems).toEqual([
		'Ignoring unknown module \'rounded_lid\' in file d.scad, line 1',
		'Ignoring unknown variable "heigth" in file d.scad, line 2',
		'Children of rotate_extrude() may not lie across the Y axis (Range of X coords for all children [-2.00 : 4.00])',
		'Too many unnamed arguments supplied in file MCAD/boxes.scad, line 9',
	])
})

it('names a missing file as missing, not as a problem too', async () => {
	engineSays('WARNING: Can\'t find include file \'gone.scad\'. in file /design/d.scad, line 1', 'ERROR: Can\'t open file \'/design/gone.svg\', import() at line 3')
	expect(await draw()).toMatchObject({ missing: ['gone.scad', 'gone.svg'], problems: [] })
})

it('leaves out what changes nothing in the model, and what the design says itself', async () => {
	engineSays(
		'ECHO: "WARNING: mine"',
		'DEPRECATED: The assign() module will be removed in future releases.',
		'TRACE: called by \'a\' in file /design/d.scad, line 2',
		'WARNING: "width" was assigned on line 1 but was overwritten in file /design/d.scad, line 2',
		'WARNING: Viewall and autocenter disabled in favor of $vp*',
		'WARNING: PolySet -> Manifold conversion failed: NotManifold',
		'Trying to repair and reconstruct mesh..',
	)
	expect((await draw()).problems).toEqual([])
})

it('stops at a length a person reads', async () => {
	engineSays(...Array.from({ length: 5000 }, (_, i) => `WARNING: Ignoring unknown variable "v${i}" in file /design/d.scad, line ${i}`))
	expect((await draw()).problems).toHaveLength(20)
})
