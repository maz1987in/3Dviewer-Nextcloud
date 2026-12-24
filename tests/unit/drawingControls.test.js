/**
 * The tools panel's section for a flat drawing: its sheets that aren't shown, and the tools
 * that are off for it, with why.
 */
const { mountSfc } = require('./helpers/mountSfc.js')

const MODULES = {
	'../drawings/sheetsNote.js': require('../../src/drawings/sheetsNote.js'),
	'../drawings/unavailable.js': require('../../src/drawings/unavailable.js'),
}

const mount = (props) => mountSfc('DrawingControls', props, MODULES)

afterEach(() => document.body.replaceChildren())

test('every tool that is off has its line, under its heading', () => {
	mount({})

	const { DRAWING_UNAVAILABLE } = require('../../src/drawings/unavailable.js')
	expect(document.getElementById('tdv-unavailable-heading').textContent.trim()).toBe('Not available for drawings')
	for (const { key, label, note } of DRAWING_UNAVAILABLE) {
		expect(document.getElementById(`tdv-unavailable-${key}`).textContent.trim()).toBe(`${label}: ${note}`)
	}
})

test('a drawing with sheets says how many aren\'t shown', () => {
	mount({ sheets: 1 })
	expect(document.querySelector('p').textContent.trim()).toBe('This drawing also has 1 sheet laid out for printing, which isn\'t shown here.')

	document.body.replaceChildren()
	mount({ sheets: 3 })
	expect(document.querySelector('p').textContent.trim()).toBe('This drawing also has 3 sheets laid out for printing, which aren\'t shown here.')
})

test('a drawing without any says nothing of them', () => {
	mount({ sheets: 0 })

	expect(document.querySelector('p')).toBeNull()
})
