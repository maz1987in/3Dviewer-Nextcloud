/**
 * What each viewer says of a drawing's sheets that aren't shown.
 */
import { sheetsNote } from '../../../src/drawings/sheetsNote.js'

test('says how many there are', () => {
	expect(sheetsNote(1)).toBe('This drawing also has 1 sheet laid out for printing, which isn\'t shown here.')
	expect(sheetsNote(3)).toBe('This drawing also has 3 sheets laid out for printing, which aren\'t shown here.')
})

test('says nothing when there are none, or for a model that isn\'t a drawing', () => {
	expect(sheetsNote(0)).toBe('')
	expect(sheetsNote(undefined)).toBe('')
})
