/**
 * What the error box says for a model that did not open: the headline and suggestions come
 * from the error's type, and the details from its message unless they only repeat the
 * headline.
 */
import { ERROR_TYPES, createErrorState, toastMessage } from '../../../src/utils/error-handler.js'

/**
 * An error as the loaders throw one.
 *
 * @param {string} type - One of ERROR_TYPES
 * @param {string} message - Its message
 * @return {Error}
 */
function typed(type, message) {
	return Object.assign(new Error(message), { type })
}

describe('createErrorState', () => {
	it('says a file with no geometry has no model to show, and what to check', () => {
		const state = createErrorState(typed(ERROR_TYPES.EMPTY, 'No geometry was found in this STL file.'))

		expect(state.type).toBe(ERROR_TYPES.EMPTY)
		expect(state.message).toBe('This file has no model to show.')
		expect(state.details).toBe('No geometry was found in this STL file.')
		expect(state.suggestions).toEqual([
			'Check that the model was saved with its geometry',
			'Try re-exporting the file from the original application',
			'Try opening the file in another 3D application',
		])
	})

	it('says a file that is not there could not be found, and not to check the connection', () => {
		const state = createErrorState(typed(ERROR_TYPES.NOT_FOUND, 'This file could not be found.'))

		expect(state.message).toBe('This file could not be found.')
		expect(state.suggestions).toEqual([
			'Reload the folder: the file may have been moved or deleted',
			'Ask its owner whether it is still shared with you',
		])
	})

	it('leaves out details that only repeat the headline', () => {
		const state = createErrorState(typed(ERROR_TYPES.NOT_FOUND, 'This file could not be found.'))

		expect(state.details).toBe(null)
	})

	it('still shows an untyped error\'s own message under the general headline', () => {
		const state = createErrorState(new Error('Unexpected token < in JSON'))

		expect(state.message).toBe('An unexpected error occurred. Please try again.')
		expect(state.details).toBe('Unexpected token < in JSON')
	})
})

describe('toastMessage', () => {
	it('shows a typed error\'s message as it is, whatever words it has', () => {
		// "found" and "format" would have been matched as English keywords
		expect(toastMessage(typed(ERROR_TYPES.EMPTY, 'No geometry was found in this STL file.'))).toBe('No geometry was found in this STL file.')
		expect(toastMessage(typed(ERROR_TYPES.FORMAT, 'Binary OFF files can\'t be opened here. Save the model as a text OFF file.'))).toBe('Binary OFF files can\'t be opened here. Save the model as a text OFF file.')
	})

	it('still words an untyped error from its English keywords', () => {
		expect(toastMessage(new Error('Failed to fetch'))).toBe('Network error. Please check your connection and try again.')
		expect(toastMessage(new Error('HTTP 404'))).toBe('File not found. The file may have been deleted, moved, or you may not have access to it.')
		expect(toastMessage(new Error('Something else'))).toBe('Something else')
		expect(toastMessage('a string')).toBe('a string')
		expect(toastMessage(null)).toBe('Unknown error occurred')
	})
})
