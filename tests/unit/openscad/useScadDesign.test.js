const mockRedraw = jest.fn()
jest.mock('../../../src/loaders/types/scad.js', () => ({ redrawDesign: (...args) => mockRedraw(...args) }))
const mockReadSets = jest.fn(async () => ({ sets: [], canSave: false }))
const mockSaveSet = jest.fn()
jest.mock('../../../src/openscad/parameterSets.js', () => ({
	...jest.requireActual('../../../src/openscad/parameterSets.js'),
	readParameterSets: (...args) => mockReadSets(...args),
	saveParameterSet: (...args) => mockSaveSet(...args),
}))

import { Object3D } from 'three'
import { recordDesign } from '../../../src/openscad/designs.js'
import { useScadDesign } from '../../../src/composables/useScadDesign.js'

const design = { name: 'a.scad', files: [], parameters: [{ name: 'n', type: 'number', initial: 1, options: null, min: null, max: null }, { name: 'v', type: 'vector', initial: [1, 2], options: null, min: null, max: null }] }
const model = (of = design, report = undefined) => {
	const object = new Object3D()
	recordDesign(object, of, report)
	return object
}
const settle = (ms = 300) => jest.advanceTimersByTimeAsync(ms)

let onDrawn
let custom
beforeEach(() => {
	jest.useFakeTimers()
	mockRedraw.mockReset().mockImplementation(async () => new Object3D())
	onDrawn = jest.fn()
	custom = useScadDesign({ onDrawn })
	custom.describe(model())
})
afterEach(() => jest.useRealTimers())

it('has nothing to show for a model that is no design, or has no settings', () => {
	expect(custom.state.value).toMatchObject({ values: {}, changed: false, busy: false, error: '' })
	custom.describe(new Object3D())
	expect(custom.state.value).toBeNull()
	custom.describe(model({ ...design, parameters: [] }))
	expect(custom.state.value).toBeNull()
	custom.set('n', 2)
	expect(custom.state.value).toBeNull()
})

it('draws once for several quick changes, with them all', async () => {
	custom.set('n', 2)
	custom.set('n', 3)
	custom.set('v', [1, 5])
	expect(custom.state.value).toMatchObject({ busy: true, changed: true })
	await settle()
	expect(mockRedraw).toHaveBeenCalledTimes(1)
	expect(mockRedraw.mock.calls[0].slice(0, 2)).toEqual([design, { n: 3, v: [1, 5] }])
	expect(onDrawn).toHaveBeenCalledTimes(1)
	expect(custom.state.value.busy).toBe(false)
})

it('ends the drawing under way for a newer change, and shows only the newer', async () => {
	const pending = []
	mockRedraw.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
	custom.set('n', 2)
	await settle()
	custom.set('n', 3)
	expect(mockRedraw.mock.calls[0][2].signal.aborted).toBe(true)
	await settle()
	const [first, second] = [new Object3D(), new Object3D()]
	pending[0](first)
	pending[1](second)
	await settle(0)
	expect(onDrawn.mock.calls).toEqual([[second]])
})

it('has what OpenSCAD reported of the model shown, and of each drawn after it', async () => {
	custom.describe(model(design, { missing: ['gone.stl'], problems: ['Ignoring unknown module \'lid\''] }))
	expect(custom.state.value.problems).toEqual(['A file the model uses could not be loaded: gone.stl', 'Ignoring unknown module \'lid\''])

	mockRedraw.mockResolvedValueOnce(model(design, { missing: [], problems: ['Ignoring unknown variable "x"'] }))
	custom.set('n', 2)
	await settle()
	expect(custom.state.value.problems).toEqual(['Ignoring unknown variable "x"'])

	// The model stays as it was, and so does what is said of it
	mockRedraw.mockRejectedValueOnce(new Error('Too thin'))
	custom.set('n', 0)
	await settle()
	expect(custom.state.value.problems).toEqual(['Ignoring unknown variable "x"'])

	mockRedraw.mockResolvedValueOnce(model())
	custom.reset()
	await settle()
	expect(custom.state.value.problems).toEqual([])
})

it('says why a drawing failed, and goes back with Reset', async () => {
	mockRedraw.mockRejectedValueOnce(new Error('Too thin'))
	custom.set('n', 0)
	await settle()
	expect(onDrawn).not.toHaveBeenCalled()
	expect(custom.state.value).toMatchObject({ error: 'Too thin', busy: false })
	custom.reset()
	await settle()
	expect(mockRedraw.mock.calls[1][1]).toEqual({})
	expect(custom.state.value).toMatchObject({ error: '', changed: false, values: {} })
})

it('draws nothing more for a file that was closed', async () => {
	custom.set('n', 2)
	custom.describe(null)
	await settle()
	expect(mockRedraw).not.toHaveBeenCalled()
	expect(custom.state.value).toBeNull()
})

it('draws at once with the settings a view link gives, and says which differ from the file', async () => {
	expect(custom.changes()).toBeNull()
	const drawing = custom.take({ n: 4, gone: 1 })
	expect(custom.state.value).toMatchObject({ values: { n: 4 }, changed: true, busy: true })
	await expect(drawing).resolves.toBe(true)
	expect(mockRedraw).toHaveBeenCalledTimes(1)
	expect(mockRedraw.mock.calls[0][1]).toEqual({ n: 4 })
	expect(onDrawn).toHaveBeenCalledTimes(1)
	expect(custom.changes()).toEqual({ n: 4 })
})

it('takes nothing from a link with none of the design\'s settings', () => {
	expect(custom.take({ gone: 1 })).toBeNull()
	custom.describe(new Object3D())
	expect(custom.take({ n: 4 })).toBeNull()
	expect(mockRedraw).not.toHaveBeenCalled()
})

it('says a link\'s drawing was not shown when a newer change took over', async () => {
	let finish
	mockRedraw.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
	const drawing = custom.take({ n: 4 })
	await settle(0)
	custom.set('n', 5)
	finish(new Object3D())
	await expect(drawing).resolves.toBe(false)
	await settle()
	expect(onDrawn).toHaveBeenCalledTimes(1)
	expect(custom.changes()).toEqual({ n: 5 })
})

describe('parameter sets', () => {
	const place = { dir: '/models', name: 'a.scad' }
	const sets = [{ name: 'Big', values: { n: '9', v: '[3, 4]' } }, { name: 'Odd', values: { gone: '1' } }]
	const opened = async () => {
		mockReadSets.mockResolvedValueOnce({ sets, canSave: true })
		custom.describe(model(), place)
		await settle(0)
	}

	beforeEach(() => {
		mockReadSets.mockClear()
		mockSaveSet.mockReset()
	})

	it('reads none without the design\'s place, nor for a model with no settings', async () => {
		custom.describe(model())
		custom.describe(model({ ...design, parameters: [] }), place)
		await settle(0)
		expect(mockReadSets).not.toHaveBeenCalled()
	})

	it('reads the sets of the design opened, and offers saving where it may be', async () => {
		await opened()
		expect(mockReadSets).toHaveBeenCalledWith(place)
		expect(custom.state.value).toMatchObject({ sets, canSave: true, set: '' })
	})

	it('keeps no sets read for a design closed since', async () => {
		let finish
		mockReadSets.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
		custom.describe(model(), place)
		await settle(0)
		custom.describe(model())
		finish({ sets, canSave: true })
		await settle(0)
		expect(custom.state.value).toMatchObject({ sets: [], canSave: false })
	})

	it('draws with a set\'s settings, and says which set until one is changed by hand', async () => {
		await opened()
		await custom.useSet('Big')
		expect(custom.state.value).toMatchObject({ set: 'Big', values: { n: 9, v: [3, 4] }, changed: true })
		await settle()
		expect(mockRedraw.mock.calls[0][1]).toEqual({ n: 9, v: [3, 4] })
		custom.set('n', 2)
		expect(custom.state.value.set).toBeNull()
		custom.reset()
		expect(custom.state.value).toMatchObject({ set: '', values: {} })
	})

	it('draws the file\'s own values for a set with none of the design\'s settings, or none of that name', async () => {
		await opened()
		await custom.useSet('Odd')
		expect(custom.state.value).toMatchObject({ set: 'Odd', values: {}, changed: false })
		custom.set('n', 2)
		await custom.useSet('')
		expect(custom.state.value).toMatchObject({ set: '', values: {} })
	})

	it('saves every setting as a set, and shows it chosen', async () => {
		await opened()
		custom.set('n', 5)
		mockSaveSet.mockResolvedValueOnce([...sets, { name: 'Mine', values: { n: '5', v: '[1, 2]' } }])
		await expect(custom.saveSet('  Mine ')).resolves.toBe(true)
		expect(mockSaveSet).toHaveBeenCalledWith(place, 'Mine', { n: '5', v: '[1, 2]' })
		expect(custom.state.value).toMatchObject({ set: 'Mine', saved: 'Mine', saving: false, saveError: '' })
		expect(custom.state.value.sets.map(({ name }) => name)).toEqual(['Big', 'Odd', 'Mine'])
		custom.set('n', 6)
		expect(custom.state.value.saved).toBe('')
	})

	it('says why a set was not saved', async () => {
		await opened()
		mockSaveSet.mockRejectedValueOnce(Object.assign(new Error('nope'), { response: { status: 403 } }))
		await expect(custom.saveSet('Mine')).resolves.toBe(false)
		expect(custom.state.value).toMatchObject({ saving: false, set: '' })
		expect(custom.state.value.saveError).toMatch(/could not be saved/)
		const { NotSetsFile } = jest.requireActual('../../../src/openscad/parameterSets.js')
		mockSaveSet.mockRejectedValueOnce(new NotSetsFile('/models/a.json'))
		await custom.saveSet('Mine')
		expect(custom.state.value.saveError).toMatch(/holds something else/)
	})

	it('saves nothing without a name or a place', async () => {
		await opened()
		await expect(custom.saveSet('   ')).resolves.toBe(false)
		custom.describe(model())
		await expect(custom.saveSet('Mine')).resolves.toBe(false)
		expect(mockSaveSet).not.toHaveBeenCalled()
	})
})
