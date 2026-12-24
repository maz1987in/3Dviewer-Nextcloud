/**
 * The statistics panel's rows for what a drawing holds that isn't shown.
 */
const { mountSfc } = require('./helpers/mountSfc.js')

const MODULES = { '../utils/displayNumber.js': require('../../src/utils/displayNumber.js') }

const rows = () => [...document.querySelectorAll('.stat-row')].map((row) => [...row.children].map((cell) => cell.textContent.trim()))

afterEach(() => document.body.replaceChildren())

test('names each kind with how many there are', () => {
	mountSfc('UndrawnStats', { undrawn: [{ kind: 'images', count: 2 }, { kind: 'solids', count: 1200 }, { kind: 'other', count: 1 }] }, MODULES)

	expect(document.body.textContent).toContain('This file also holds things that aren\'t shown here:')
	expect(rows()).toEqual([['Images:', '2'], ['Solids and surfaces:', '1,200'], ['Other objects:', '1']])
})

test('names the other drawings, to look for them', () => {
	mountSfc('UndrawnStats', { undrawn: [{ kind: 'external', count: 2, names: ['Site plan.dwg', 'grid.dwg'] }] }, MODULES)

	expect(rows()).toEqual([['Other drawings:', 'Site plan.dwg, grid.dwg']])
})

test('has a name for every kind there is', async () => {
	const { UNDRAWN_KINDS } = await import('../../src/drawings/undrawn.js')
	mountSfc('UndrawnStats', { undrawn: UNDRAWN_KINDS.map((kind) => ({ kind, count: 1, names: ['a.dwg'] })) }, MODULES)

	expect(rows().every(([label]) => /^[A-Z][a-z ]+:$/.test(label))).toBe(true)
	expect(rows()).toHaveLength(UNDRAWN_KINDS.length)
	expect(new Set(rows().map(([label]) => label)).size).toBe(UNDRAWN_KINDS.length)
})
