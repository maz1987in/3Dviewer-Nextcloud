/**
 * The key to Compare's Changes: the smallest change coloured is a field, in the key's own
 * unit, that asks for a measure with the size typed, or the automatic size back.
 */
const { mountSfc } = require('./helpers/mountSfc.js')
const { nextTick } = require('vue')

const MODULES = {
	'@nextcloud/l10n': {
		translate: (_app, text, vars = {}) => text.replace(/{(\w+)}/g, (_, k) => String(vars[k])),
		translatePlural: (_app, one, many, count, vars = {}) => (count === 1 ? one : many).replace(/{(\w+)}/g, (_, k) => String(vars[k])),
	},
	'../utils/displayNumber.js': require('../../src/utils/displayNumber.js'),
	'../utils/sourceUnits.js': require('../../src/utils/sourceUnits.js'),
}

const done = (overrides = {}) => ({ state: 'done', progress: 1, tolerance: 0.087, automatic: true, largestAdded: 1.2, largestRemoved: 0.4, unchanged: false, ...overrides })
const format = (mm) => `${mm} mm`

function mount(props) {
	return mountSfc('VersionChangesKey', { format, hoverMm: null, perMillimetre: 1, unitSuffix: 'mm', chosenMm: null, farMm: null, ...props }, MODULES)
}

const field = () => document.querySelector('input.diff-changes-size-input')
const farField = () => document.querySelector('input.diff-changes-far-input')
const button = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
const change = (value) => {
	field().value = value
	field().dispatchEvent(new Event('change'))
}

afterEach(() => document.body.replaceChildren())

test('shows the size in use in the key\'s unit, named, and asks for a size typed, in millimetres', () => {
	const { events } = mount({ state: done(), perMillimetre: 1 / 25.4, unitSuffix: 'in' })
	// Three significant figures: 0.087 mm is 0.00343 in, not 0.003
	expect(field().value).toBe('0.00343')
	expect(field().getAttribute('aria-label')).toBe('Smallest change coloured, in in')
	expect(document.body.textContent).toContain('Colour changes over')

	change('0.01')
	expect(events).toEqual([['setTolerance', [expect.closeTo(0.254, 9)]]])
})

test('an empty field, 0 or a negative number asks for the automatic size', () => {
	const { events } = mount({ state: done() })
	change('')
	change('0')
	change('-2')
	expect(events).toEqual([['setTolerance', [null]], ['setTolerance', [null]], ['setTolerance', [null]]])
})

test('a size chosen is shown, with a button that puts the automatic size back; none without one', async () => {
	const { events, props } = mount({ state: done({ tolerance: 0.5, automatic: false }), chosenMm: 0.5 })
	expect(field().value).toBe('0.500')
	button('Automatic').focus()
	button('Automatic').click()
	expect(events).toEqual([['setTolerance', [null]]])

	props.chosenMm = null
	props.state = done()
	await nextTick()
	expect(button('Automatic')).toBeUndefined()
	// The button has gone: the keyboard is on the field it was beside
	expect(document.activeElement).toBe(field())
})

test('the field stays while it measures again, so the keyboard keeps its place, showing the size asked for', async () => {
	const { props } = mount({ state: done() })
	field().focus()
	props.state = { state: 'running', progress: 0.2, tolerance: 0, automatic: true, largestAdded: 0, largestRemoved: 0, unchanged: false }
	props.chosenMm = 2
	await nextTick()
	expect(document.activeElement).toBe(field())
	expect(field().value).toBe('2.00')
})

test('with nothing changed by more than the size, the field is there to lower it', () => {
	mount({ state: done({ unchanged: true, tolerance: 5, automatic: false }), chosenMm: 5 })
	expect(document.body.textContent).toContain('Nothing changed by more than 5 mm')
	expect(field().value).toBe('5.00')
})

test('a size far under one of the unit keeps three figures, so the field shows the size in use', () => {
	mount({ state: done({ tolerance: 0.0127, automatic: false }), chosenMm: 0.0127, perMillimetre: 1 / 25.4, unitSuffix: 'in' })
	expect(field().value).toBe('0.000500')
})

test('what is typed stays while it measures, however often the progress changes', async () => {
	const { props } = mount({ state: done() })
	field().focus()
	field().value = '0.4'
	field().dispatchEvent(new Event('input'))
	props.state = { ...done(), state: 'running', progress: 0.2 }
	await nextTick()
	props.state = { ...done(), state: 'running', progress: 0.4 }
	await nextTick()
	expect(field().value).toBe('0.4')
})

test('text the browser cannot read as a number asks for nothing, and the size in use comes back', async () => {
	const { events } = mount({ state: done({ tolerance: 0.5 }) })
	// A browser reads "0,2" in a field for numbers as empty, and says the input is bad
	Object.defineProperty(field(), 'validity', { value: { badInput: true } })
	change('')
	await nextTick()
	expect(events).toEqual([])
	expect(field().value).toBe('0.500')
})

describe('leaving out points far from the mesh', () => {
	const scanMesh = (overrides = {}) => done({ scanMesh: true, farMm: null, leftOut: 0, ...overrides })

	test('a scan against a mesh has the field, empty at first; two meshes or two scans do not', async () => {
		const { props } = mount({ state: done() })
		expect(farField()).toBeNull()
		props.state = scanMesh()
		await nextTick()
		expect(farField().value).toBe('')
		expect(farField().getAttribute('aria-label')).toBe('Leave out points further than this, in mm')
		// While it measures again, the field stays, so the keyboard keeps its place
		farField().focus()
		props.state = { ...scanMesh(), state: 'running', progress: 0.1 }
		await nextTick()
		expect(document.activeElement).toBe(farField())
	})

	test('a size typed asks for it in millimetres; empty or 0 leaves none out; unreadable text asks for nothing', () => {
		const { events } = mount({ state: scanMesh(), perMillimetre: 1 / 25.4, unitSuffix: 'in' })
		farField().value = '2'
		farField().dispatchEvent(new Event('change'))
		farField().value = ''
		farField().dispatchEvent(new Event('change'))
		Object.defineProperty(farField(), 'validity', { value: { badInput: true } })
		farField().dispatchEvent(new Event('change'))
		expect(events).toEqual([['setFar', [expect.closeTo(50.8, 9)]], ['setFar', [null]]])
	})

	test('the size in use is shown, and the key says how many points it left out', () => {
		mount({ state: scanMesh({ farMm: 20, leftOut: 1204 }), farMm: 20 })
		expect(farField().value).toBe('20.0')
		expect(document.body.textContent).toContain(`${(1204).toLocaleString('en')} points further than 20 mm left out`)
	})

	test('the count of points left out has the grey swatch they are drawn in', () => {
		mount({ state: scanMesh({ farMm: 20, leftOut: 3 }), farMm: 20 })
		const swatch = document.querySelector('.diff-swatch-left-out')
		expect(swatch).not.toBeNull()
		expect(swatch.getAttribute('aria-hidden')).toBe('true')
		expect(swatch.parentElement.textContent).toContain('3 points further than 20 mm left out')
	})

	test('with none left out, there is no grey swatch', () => {
		mount({ state: scanMesh({ farMm: 20, leftOut: 0 }), farMm: 20 })
		expect(document.querySelector('.diff-swatch-left-out')).toBeNull()
	})

	test('with the points left out all on one side, that side is said to be empty only within the size', () => {
		mount({ state: scanMesh({ largestAdded: 0, largestRemoved: 0.3, farMm: 10, leftOut: 5000 }), farMm: 10 })
		expect(document.body.textContent).toContain('Nothing added within 10 mm')
		expect(document.body.textContent).toContain('Removed, up to 0.3 mm')
		expect(document.body.textContent).not.toMatch(/Nothing added(?! within)/)
	})

	test('with nothing coloured besides the points left out, the key says so', () => {
		mount({ state: scanMesh({ unchanged: true, farMm: 0.1, leftOut: 1 }), farMm: 0.1 })
		expect(document.body.textContent).toContain('Nothing changed by more than 0.087 mm, besides the points left out')
		expect(document.body.textContent).toContain('1 point further than 0.1 mm left out')
	})

	const farUnder = (props) => mount(props).host.querySelector('.diff-changes-far-under')

	test('a far size at or under the smallest change coloured is said to leave nothing to colour', () => {
		expect(farUnder({ state: scanMesh({ unchanged: true, farMm: 0.05, leftOut: 40 }), farMm: 0.05 }).textContent)
			.toContain('Nothing can be coloured: points further than 0.05 mm are left out, and only changes over 0.087 mm are coloured')
		expect(farUnder({ state: scanMesh({ unchanged: true, farMm: 0.087, leftOut: 40 }), farMm: 0.087 })).not.toBeNull()
		// The same size typed in both, the smallest change a rounding under it after a unit's round trip
		expect(farUnder({ state: scanMesh({ unchanged: true, tolerance: 0.6789999999999999, farMm: 0.679, leftOut: 40 }), farMm: 0.679 })).not.toBeNull()
	})

	test('a far size over the smallest change, or none, says nothing of it', () => {
		expect(farUnder({ state: scanMesh({ farMm: 20, leftOut: 3 }), farMm: 20 })).toBeNull()
		expect(farUnder({ state: scanMesh({ farMm: null, leftOut: 0 }) })).toBeNull()
		expect(farUnder({ state: { ...scanMesh({ farMm: 0.05 }), state: 'running', progress: 0.5 }, farMm: 0.05 })).toBeNull()
	})
})
