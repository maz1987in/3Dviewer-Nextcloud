/**
 * The STEP loader keeps what the file says about each product on the parts OCCT makes of
 * it, and opens the model as before when that cannot be read.
 */

import StepLoader from '../../../src/loaders/types/step.js'
import { fileProperties } from '../../../src/utils/fileProperties.js'

const mockReadStepFile = jest.fn()

jest.mock('../../../src/loaders/occt-runtime.js', () => {
	const actual = jest.requireActual('../../../src/loaders/occt-runtime.js')
	return {
		...actual,
		getOcct: async () => ({ ReadStepFile: mockReadStepFile }),
	}
})

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/** What OCCT returns for a kit of one bolt: one triangle. */
const KIT = {
	success: true,
	root: { name: '', meshes: [], children: [{ name: 'Kit', meshes: [0], children: [] }] },
	meshes: [{
		name: 'Bolt',
		attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] } },
		index: { array: [0, 1, 2] },
	}],
}

const STEP = [
	'ISO-10303-21;', 'HEADER;', 'ENDSEC;', 'DATA;',
	"#1=APPLICATION_CONTEXT('');",
	"#10=PRODUCT('B-12','Bolt','M6 bolt',(#3));",
	"#11=PRODUCT_DEFINITION_FORMATION('C','',#10);",
	'ENDSEC;', 'END-ISO-10303-21;',
].join('\n')

/**
 * @param {string} text - A file's text
 * @return {ArrayBuffer} Its bytes
 */
const bytes = (text) => {
	const buffer = Buffer.from(text, 'utf8')
	return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
}

/**
 * @param {object} root - A loaded model
 * @param {string} name - A node's name
 * @return {object} The node
 */
const named = (root, name) => {
	let found = null
	root.traverse((node) => {
		if (!found && node.name === name) {
			found = node
		}
	})
	return found
}

beforeEach(() => {
	mockReadStepFile.mockReset()
	mockReadStepFile.mockReturnValue(KIT)
})

it('keeps a product\'s number, description and revision on its part', async () => {
	const result = await new StepLoader().loadModel(bytes(STEP), {})
	const model = result.object3D
	expect(fileProperties(named(model, 'Bolt'))).toEqual({ kind: 'step', id: 'B-12', description: 'M6 bolt', revision: 'C', groups: [] })
})

it('reads no products for a thumbnail, which shows none', async () => {
	const result = await new StepLoader().loadModel(bytes(STEP), { thumbnail: true })
	expect(named(result.object3D, 'Bolt')).not.toBeNull()
	expect(fileProperties(named(result.object3D, 'Bolt'))).toBeNull()
})

it('opens the model when its products cannot be read', async () => {
	let loaded
	await jest.isolateModulesAsync(async () => {
		jest.doMock('../../../src/loaders/stepProducts.js', () => ({
			readProducts: () => { throw new Error('unreadable') },
			attachStepProducts: jest.requireActual('../../../src/loaders/stepProducts.js').attachStepProducts,
		}))
		const { default: Loader } = await import('../../../src/loaders/types/step.js')
		loaded = await new Loader().loadModel(bytes(STEP), {})
	})
	const model = loaded.object3D
	expect(named(model, 'Bolt')).not.toBeNull()
	// It was the products that failed: the bolt has none
	expect(fileProperties(named(model, 'Bolt'))).toBeNull()
})
