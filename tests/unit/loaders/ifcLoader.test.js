/**
 * The IFC loader's bridge from web-ifc to three.js, with web-ifc itself reading the file:
 * colours are the file's, and a shape or a colour used many times is held once.
 */
import fs from 'node:fs'
import path from 'node:path'
import IfcLoader from '../../../src/loaders/types/ifc.js'
import { createIfcApi } from '../../../src/loaders/ifcRuntime.js'

jest.mock('../../../src/loaders/ifcRuntime.js', () => ({
	...jest.requireActual('../../../src/loaders/ifcRuntime.js'),
	createIfcApi: jest.fn(),
}))

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const FILE = fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/two-walls.ifc'), 'utf8')

/**
 * @param {string} text - An IFC file
 * @return {Promise<object>} The model
 */
async function load(text) {
	const { object3D } = await new IfcLoader().loadModel(new Uint8Array(Buffer.from(text)).buffer, {})
	return object3D
}

describe('read with web-ifc', () => {
	let api

	beforeAll(async () => {
		const { IfcAPI } = jest.requireActual('web-ifc')
		api = new IfcAPI()
		api.SetWasmPath(`${path.resolve(process.cwd(), 'node_modules/web-ifc')}/`, true)
		await api.Init()
	})

	beforeEach(() => {
		createIfcApi.mockResolvedValue(api)
	})

	it('draws an element in the colour the file gives it', async () => {
		const styled = FILE.replace('ENDSEC;\nEND-ISO', [
			'#900=IFCCOLOURRGB($,0.5,0.25,0.1);',
			'#901=IFCSURFACESTYLERENDERING(#900,0.,$,$,$,$,$,$,.NOTDEFINED.);',
			"#902=IFCSURFACESTYLE('Timber',.BOTH.,(#901));",
			'#903=IFCSTYLEDITEM(#23,(#902),$);',
			'ENDSEC;\nEND-ISO',
		].join('\n'))
		expect(styled).not.toBe(FILE)

		const root = await load(styled)

		expect(root.children.map((mesh) => mesh.material.color.getHexString())).toContain('80401a')
	})
})
