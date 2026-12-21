import { changedSettings, changedValues, linkedValues, readParameters } from '../../../src/openscad/parameters.js'

const listed = [
	{ name: 'wall_width', caption: 'In mm', group: 'Parameters', type: 'number', initial: 2, min: 0, max: 5, step: 0.5 },
	{ name: 'label', group: 'Text', type: 'string', initial: 'Hi', maxLength: 8 },
	{ name: 'style', group: 'Text', type: 'string', initial: 'a', options: [{ name: 'First', value: 'a' }, { name: 'Second', value: 'b' }] },
	{ name: 'lid', group: 'Text', type: 'boolean', initial: false },
	{ name: 'size', group: 'Text', type: 'number', initial: [1, 2.5, 3] },
]

it('reads each kind of setting with its limits', () => {
	const [wall, label, style, lid, size] = readParameters(listed)
	expect(wall).toEqual({ name: 'wall_width', label: 'wall width', caption: 'In mm', group: 'Parameters', type: 'number', initial: 2, options: null, min: 0, max: 5, step: 0.5, maxLength: null })
	expect(label).toMatchObject({ type: 'string', maxLength: 8, caption: '' })
	expect(style.options).toEqual([{ name: 'First', value: 'a' }, { name: 'Second', value: 'b' }])
	expect(lid).toMatchObject({ type: 'boolean', initial: false })
	expect(size).toMatchObject({ type: 'vector', initial: [1, 2.5, 3], options: null })
})

it('leaves out what it can\'t offer', () => {
	expect(readParameters(undefined)).toEqual([])
	expect(readParameters([
		{ name: 'a b;', type: 'number', initial: 1 },
		{ name: 'x', type: 'number', initial: null },
		{ name: 'y', type: 'number', initial: [] },
		{ name: 'z', type: 'colour', initial: 'red' },
	])).toEqual([])
})

it('writes only what changed, as OpenSCAD reads it', () => {
	const parameters = readParameters(listed)
	expect(changedSettings(parameters, {})).toEqual([])
	expect(changedSettings(parameters, { wall_width: 2, label: 'Hi', size: [1, 2.5, 3] })).toEqual([])
	expect(changedSettings(parameters, { wall_width: 3.5, label: 'a "b" \\ c\nd', lid: true, size: [1, 2, 3], other: 1 }))
		.toEqual(['wall_width=3.5', 'label="a \\"b\\" \\\\ c\\nd"', 'lid=true', 'size=[1,2,3]'])
})

it('can\'t be made to write a setting that ends early', () => {
	const [written] = changedSettings(readParameters(listed), { label: '"; cube(1); x="' })
	expect(written).toBe('label="\\"; cube(1); x=\\""')
})

describe('the settings a view link carries', () => {
	const parameters = readParameters(listed)

	it('are those that differ from the file, by name', () => {
		expect(changedValues(parameters, {})).toBeNull()
		expect(changedValues(parameters, { wall_width: 2, label: 'Hi' })).toBeNull()
		expect(changedValues(parameters, { wall_width: 3, lid: false, size: [1, 2.5, 4] })).toEqual({ wall_width: 3, size: [1, 2.5, 4] })
	})

	it('apply as the Customizer could have set them', () => {
		expect(linkedValues(parameters, { wall_width: 4, label: 'Größe 3', style: 'b', lid: true, size: [3, 2, 1] }))
			.toEqual({ wall_width: 4, label: 'Größe 3', style: 'b', lid: true, size: [3, 2, 1] })
	})

	it('are held to the limits the design gives', () => {
		expect(linkedValues(parameters, { wall_width: 50 })).toEqual({ wall_width: 5 })
		expect(linkedValues(parameters, { wall_width: -1 })).toEqual({ wall_width: 0 })
	})

	it.each([
		['a setting the design no longer has', { width: 3 }],
		['a number as text', { wall_width: '3' }],
		['a text too long for the setting', { label: 'Much too long' }],
		['a choice the design does not offer', { style: 'c' }],
		['a switch as a number', { lid: 1 }],
		['a vector of another length', { size: [1, 2] }],
		['a vector with text in it', { size: [1, 'x', 3] }],
		['a name from Object.prototype', JSON.parse('{"__proto__": {"wall_width": 3}, "constructor": 1}')],
	])('leave out %s, and keep the rest', (_, linked) => {
		expect(linkedValues(parameters, linked)).toBeNull()
		expect(linkedValues(parameters, { ...linked, lid: true })).toEqual({ lid: true })
	})
})
