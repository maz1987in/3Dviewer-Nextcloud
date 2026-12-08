/**
 * The Parts filter's search: names first, then what the file says about a part, in the
 * tree's order, at most the limit in all.
 */
import * as THREE from 'three'
import { createPartsModel } from '../../../src/utils/partsTree.js'
import { searchParts, searchable } from '../../../src/utils/partSearch.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const mesh = (name) => {
	const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
	m.name = name
	return m
}

/** Root > [ Frame > [Bolt, Nut], Washer, Fire door ] */
function model() {
	const frame = new THREE.Group()
	frame.name = 'Frame'
	frame.add(mesh('Bolt'), mesh('Nut'))
	const root = new THREE.Group()
	root.add(frame, mesh('Washer'), mesh('Fire door'))
	return createPartsModel(root)
}

/** Each part's properties by its name */
const byName = (table) => (record) => table[record.label] ?? null

const found = (result) => result.matches.map(({ record, property }) => [record.label, property ? `${property.name}: ${property.value}` : null])

describe('searchParts', () => {
	it('lists name matches first, then property matches, each in the tree\'s order', () => {
		const props = byName({
			Washer: [searchable('Rating', 'fire-proof')],
			Nut: [searchable('Note', 'fire tested')],
		})
		expect(found(searchParts(model(), 'fire', props))).toEqual([
			['Fire door', null],
			['Nut', 'Note: fire tested'],
			['Washer', 'Rating: fire-proof'],
		])
	})

	it('does not list a part matched by its name again for a property', () => {
		const props = byName({ 'Fire door': [searchable('FireRating', '2HR')] })
		expect(found(searchParts(model(), 'fire', props))).toEqual([['Fire door', null]])
	})

	it('matches a property\'s name, its value, or both as "name: value", in any case', () => {
		const props = byName({ Bolt: [searchable('partNumber', 'B-12')] })
		const m = model()
		for (const query of ['PARTNUMBER', 'b-12', 'partNumber: B-12', '  b-1 ']) {
			expect(found(searchParts(m, query, props))).toEqual([['Bolt', 'partNumber: B-12']])
		}
		expect(searchParts(m, 'partNumber B-12', props).matches).toEqual([])
	})

	it('shows the first property that matches', () => {
		const props = byName({ Bolt: [searchable('Size', 'M6'), searchable('Grade', 'M6 8.8')] })
		expect(found(searchParts(model(), 'm6', props))).toEqual([['Bolt', 'Size: M6']])
	})

	it('searches lists of properties shared between parts', () => {
		const shared = [searchable('FireRating', '2HR')]
		const props = byName({ Bolt: [shared], Nut: [[searchable('Other', 'x')], shared] })
		expect(found(searchParts(model(), '2hr', props))).toEqual([
			['Bolt', 'FireRating: 2HR'],
			['Nut', 'FireRating: 2HR'],
		])
	})

	it('looks through a list shared by many parts once a search', () => {
		let reads = 0
		const counted = { name: 'Type', value: 'Bracket', get text() { reads++; return 'type: bracket' } }
		const shared = [counted]
		const props = byName({ Bolt: [shared], Nut: [shared], Washer: [shared] })
		expect(searchParts(model(), 'zzz', props).matches).toEqual([])
		expect(reads).toBe(1)
		expect(found(searchParts(model(), 'brack', props))).toEqual([
			['Bolt', 'Type: Bracket'],
			['Nut', 'Type: Bracket'],
			['Washer', 'Type: Bracket'],
		])
		expect(reads).toBe(2)
	})

	it('matches a dash with any dash: a hyphen typed finds an en dash shown, and back', () => {
		const props = byName({
			Bolt: [searchable('Uniclass 2015', 'Ss_25_10_30 – Wall systems')],
			Nut: [searchable('Size', '1 – 10 mm')],
			Washer: [searchable('partNumber', 'W-8')],
		})
		const m = model()
		expect(found(searchParts(m, 'ss_25_10_30 - wall', props))).toEqual([['Bolt', 'Uniclass 2015: Ss_25_10_30 – Wall systems']])
		expect(found(searchParts(m, '1-10', props))).toEqual([])
		expect(found(searchParts(m, '1 - 10 mm', props))).toEqual([['Nut', 'Size: 1 – 10 mm']])
		expect(found(searchParts(m, 'W–8', props))).toEqual([['Washer', 'partNumber: W-8']])
		expect(found(searchParts(m, 'W—8', props))).toEqual([['Washer', 'partNumber: W-8']])
		// Each other dash, the minus sign, and the full-width and small hyphen-minus
		for (const dash of ['\u2010', '\u2011', '\u2012', '\u2015', '\u2212', '\uFE58', '\uFE63', '\uFF0D']) {
			expect(found(searchParts(m, `W${dash}8`, props))).toEqual([['Washer', 'partNumber: W-8']])
		}
	})

	it('counts both kinds of match against the limit', () => {
		const props = byName({ Bolt: [searchable('Tag', 'fire')], Nut: [searchable('Tag', 'fire')] })
		const result = searchParts(model(), 'fire', props, 2)
		expect(found(result)).toEqual([['Fire door', null], ['Bolt', 'Tag: fire']])
		expect(result.truncated).toBe(true)

		const all = searchParts(model(), 'fire', props, 3)
		expect(all.matches).toHaveLength(3)
		expect(all.truncated).toBe(false)
	})

	it('looks at no property once names fill the limit', () => {
		const props = jest.fn(() => [searchable('Tag', 'r')])
		const result = searchParts(model(), 'r', props, 1)
		expect(found(result)).toEqual([['Frame', null]])
		expect(result.truncated).toBe(true)
		expect(props).not.toHaveBeenCalled()
	})

	it('finds nothing for an empty query', () => {
		const props = jest.fn()
		expect(searchParts(model(), '  ', props)).toEqual({ matches: [], truncated: false })
		expect(props).not.toHaveBeenCalled()
	})

	it('walks a row with more children than a call can take', () => {
		const top = { label: 'Top' }
		const children = Array.from({ length: 200000 }, (_, i) => ({ label: `Bolt ${i}` }))
		const wide = {
			search: () => ({ matches: [], truncated: false }),
			topLevel: () => [top],
			childrenOf: (record) => (record === top ? children : []),
		}
		const props = (record) => (record === children[199999] ? [searchable('Tag', 'last')] : null)
		expect(found(searchParts(wide, 'last', props))).toEqual([['Bolt 199999', 'Tag: last']])
	})
})

describe('searchable', () => {
	it('keeps the property as it is shown and its text for matching', () => {
		expect(searchable('FireRating', '2HR')).toEqual({ name: 'FireRating', value: '2HR', text: 'firerating: 2hr' })
	})

	it('keeps the dash shown, and matches it as a hyphen', () => {
		expect(searchable('Uniclass 2015', 'Ss_25 – Walls')).toEqual({ name: 'Uniclass 2015', value: 'Ss_25 – Walls', text: 'uniclass 2015: ss_25 - walls' })
	})
})
