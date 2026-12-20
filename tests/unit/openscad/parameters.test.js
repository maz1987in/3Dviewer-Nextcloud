import { changedSettings, readParameters } from '../../../src/openscad/parameters.js'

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
