/**
 * A 3MF that Bambu Studio or OrcaSlicer saved sliced. `.gcode.3mf`, which their printers
 * take, has G-code for each plate and a 3D model with nothing in it.
 */
import { zipSync, strToU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { CONTENT_TYPES, RELS, threeMF } from './fixtures/unitFixtures.js'
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { ThreeMfLoader, slicedPlates } from '../../../src/loaders/types/threeMF.js'

jest.mock('@nextcloud/router', () => ({
	generateFilePath: (app, type, file) => `/custom_apps/${app}/${type}/${file}`,
	imagePath: (app, p) => `/custom_apps/${app}/img/${p}`,
}))

const EMPTY_MODEL = '<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources></resources><build/></model>'
const plate = (x) => strToU8(`; BambuStudio 02.01.00.59\n; total filament length [mm] : 120.5\nM83\nG1 Z.2\nG1 X${x} E1\nG1 Z.4\nG1 X0 E1\n`)

const archive = (files) => zipSync({
	'[Content_Types].xml': strToU8(CONTENT_TYPES),
	'_rels/.rels': strToU8(RELS),
	...files,
})
const sliced = (files = { 'Metadata/plate_1.gcode': plate(10) }) => archive({ '3D/3dmodel.model': strToU8(EMPTY_MODEL), ...files })
const load = async (bytes, filename, plate = null) => (await new ThreeMfLoader().loadModel(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), { filename, plate })).object3D

const isToolpath = (object) => object.name === 'GCodeToolpath'

it('opens a .gcode.3mf as a toolpath', async () => {
	const object = await load(sliced(), 'Benchy.gcode.3mf')
	expect(isToolpath(object)).toBe(true)
	expect(object.children).toHaveLength(2)
	expect(object.userData.slicedPlate).toEqual({ plate: 1, plates: [1] })
	expect(object.userData.slicerSummary.filamentMm).toBe(120.5)
})

it('opens one that lost the .gcode from its name too', async () => {
	expect(isToolpath(await load(sliced(), 'Benchy.3mf'))).toBe(true)
})

it('shows the first plate of several, or the one asked for, and says which there are', async () => {
	const file = sliced({
		'Metadata/plate_10.gcode': plate(100),
		'Metadata/plate_2.gcode': plate(20),
		'Metadata/plate_2.gcode.md5': strToU8('0'),
		'Metadata/plate_2.png': strToU8('0'),
	})
	for (const [asked, shown, x] of [[null, 2, 20], [10, 10, 100], [7, 2, 20]]) {
		const object = await load(file, 'plates.gcode.3mf', asked)
		expect(object.userData.slicedPlate).toEqual({ plate: shown, plates: [2, 10] })
		expect(object.children[0].geometry.attributes.position.getX(1)).toBe(x)
	}
})

it('shows the model of a project that keeps both', async () => {
	const project = zipSync({ ...unzipSync(threeMF('millimeter')), 'Metadata/plate_1.gcode': plate(10) })
	expect(isToolpath(await load(project, 'project.3mf'))).toBe(false)
	expect(isToolpath(await load(project, 'project.gcode.3mf'))).toBe(true)
})

it('finds no plates in an ordinary or a damaged 3MF', () => {
	expect(slicedPlates(threeMF('millimeter'))).toEqual([])
	expect(slicedPlates(strToU8('PK, but nothing more'))).toEqual([])
})
