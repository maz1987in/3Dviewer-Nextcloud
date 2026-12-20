const mockRedraw = jest.fn()
jest.mock('../../../src/loaders/types/scad.js', () => ({ redrawDesign: (...args) => mockRedraw(...args) }))

import { Object3D } from 'three'
import { recordDesign } from '../../../src/openscad/designs.js'
import { useScadDesign } from '../../../src/composables/useScadDesign.js'

const design = { name: 'a.scad', files: [], parameters: [{ name: 'n', initial: 1 }, { name: 'v', initial: [1, 2] }] }
const model = (of = design) => {
	const object = new Object3D()
	recordDesign(object, of)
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
