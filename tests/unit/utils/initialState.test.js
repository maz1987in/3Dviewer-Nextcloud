/**
 * Reading what the server put in the page with IInitialState.
 */
import { readInitialState } from '../../../src/utils/initialState.js'

function provide(key, value) {
	const input = document.createElement('input')
	input.type = 'hidden'
	input.id = `initial-state-threedviewer-${key}`
	input.value = value
	document.body.appendChild(input)
}

afterEach(() => document.body.replaceChildren())

test('reads the value the server provided', () => {
	provide('embed', btoa(JSON.stringify({ enabled: true })))

	expect(readInitialState('embed')).toEqual({ enabled: true })
})

test('is null when the page has no such state', () => {
	expect(readInitialState('embed')).toBeNull()
})

test('is null on anything malformed', () => {
	provide('broken', 'not base64 json')
	provide('empty', '')

	expect(readInitialState('broken')).toBeNull()
	expect(readInitialState('empty')).toBeNull()
})

describe('on Nextcloud 36, where the page carries one JSON script the server copies into a map', () => {
	afterEach(() => { delete window._nc_initial_state })

	test('reads the value from the map', () => {
		window._nc_initial_state = new Map([['#initial-state-threedviewer-embed', { enabled: true }]])

		expect(readInitialState('embed')).toEqual({ enabled: true })
	})

	test('prefers the map to an input of the same key', () => {
		window._nc_initial_state = new Map([['#initial-state-threedviewer-embed', { enabled: true }]])
		provide('embed', btoa(JSON.stringify({ enabled: false })))

		expect(readInitialState('embed')).toEqual({ enabled: true })
	})

	test('falls back to the input when the map lacks the key', () => {
		window._nc_initial_state = new Map([['#initial-state-files-other', 1]])
		provide('embed', btoa(JSON.stringify({ enabled: true })))

		expect(readInitialState('embed')).toEqual({ enabled: true })
	})

	test('is null for a value of null in the map', () => {
		window._nc_initial_state = new Map([['#initial-state-threedviewer-embed', null]])

		expect(readInitialState('embed')).toBeNull()
	})
})
