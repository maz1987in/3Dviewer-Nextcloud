/**
 * The key to Compare's Changes: the smallest change coloured is a field, in the key's own
 * unit, that asks for a measure with the size typed, or the automatic size back.
 */
const { mountSfc } = require('./helpers/mountSfc.js')
const { nextTick } = require('vue')

const MODULES = {
	'@nextcloud/l10n': { translate: (_app, text, vars = {}) => text.replace(/{(\w+)}/g, (_, k) => String(vars[k])) },
}

const done = (overrides = {}) => ({ state: 'done', progress: 1, tolerance: 0.087, automatic: true, largestAdded: 1.2, largestRemoved: 0.4, unchanged: false, ...overrides })
const format = (mm) => `${mm} mm`

function mount(props) {
	return mountSfc('VersionChangesKey', { format, hoverMm: null, perMillimetre: 1, unitSuffix: 'mm', chosenMm: null, ...props }, MODULES)
}

const field = () => document.querySelector('input.diff-changes-size-input')
const button = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
const change = (value) => {
	field().value = value
	field().dispatchEvent(new Event('change'))
}

afterEach(() => document.body.replaceChildren())

test('shows the size in use in the key\'s unit, named, and asks for a size typed, in millimetres', () => {
	const { events } = mount({ state: done(), perMillimetre: 1 / 25.4, unitSuffix: 'in' })
	expect(field().value).toBe('0.003')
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
