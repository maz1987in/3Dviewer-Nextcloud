/**
 * What the error box says for a model that did not open: the headline and suggestions come
 * from the error's type, and the details from its message unless they only repeat the
 * headline.
 */
import { ERROR_TYPES, createErrorState, downloadError, graphicsError, noGeometry, toastMessage, unreadable } from '../../../src/utils/error-handler.js'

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
			'Reload the page: the file may have been moved or deleted',
			'Ask its owner whether it is still shared with you',
		])
	})

	it('leaves out details that only repeat the headline', () => {
		const state = createErrorState(typed(ERROR_TYPES.NOT_FOUND, 'This file could not be found.'))

		expect(state.details).toBe(null)
	})

	it.each([
		[ERROR_TYPES.EMPTY], [ERROR_TYPES.NOT_FOUND], [ERROR_TYPES.FORMAT], [ERROR_TYPES.PARSING], [ERROR_TYPES.PERMISSION],
		[ERROR_TYPES.GRAPHICS],
	])('offers no retry for %s: the same file would fail the same way', (type) => {
		expect(createErrorState(typed(type, 'x')).canRetry).toBe(false)
	})

	it.each([[ERROR_TYPES.NETWORK], [ERROR_TYPES.MEMORY], [ERROR_TYPES.UNKNOWN]])('offers a retry for %s', (type) => {
		expect(createErrorState(typed(type, 'x')).canRetry).toBe(true)
	})

	it('offers a retry for an untyped error', () => {
		expect(createErrorState(new Error('x')).canRetry).toBe(true)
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

	it('shows a refused download\'s own words, not the keyword mapping\'s', () => {
		// "permission" would have been matched as an English keyword
		expect(toastMessage(downloadError(403, 'Failed to fetch model: 403 Forbidden'))).toBe('You do not have permission to access this file.')
	})

	it('still words an untyped error from its English keywords', () => {
		expect(toastMessage(new Error('Failed to fetch'))).toBe('Network error. Please check your connection and try again.')
		expect(toastMessage(new Error('HTTP 404'))).toBe('File not found. The file may have been deleted, moved, or you may not have access to it.')
		expect(toastMessage(new Error('Something else'))).toBe('Something else')
		expect(toastMessage('a string')).toBe('a string')
		expect(toastMessage(null)).toBe('Unknown error occurred')
	})
})

describe('graphicsError', () => {
	it('says the browser could not start 3D graphics, and what to turn on, keeping three.js\'s words as its cause', () => {
		const cause = new Error('THREE.WebGLRenderer: Error creating WebGL context.')
		const error = graphicsError(cause)
		const state = createErrorState(error)

		expect(error.type).toBe(ERROR_TYPES.GRAPHICS)
		expect(error.cause).toBe(cause)
		expect(state.message).toBe('This browser could not start 3D graphics.')
		expect(state.details).toBe('3D graphics (WebGL) are turned off or not available in this browser.')
		expect(state.suggestions).toEqual([
			'Turn on hardware acceleration in the browser\'s settings',
			'Try another browser',
			'Restart the browser',
		])
	})

	it('words its toast so it stands on its own', () => {
		expect(toastMessage(graphicsError(new Error('x')))).toBe('3D graphics (WebGL) are turned off or not available in this browser.')
	})
})

/**
 * What a browser throws when it cannot make room for something.
 *
 * @param {string} name - The error's name
 * @param {string} message - Its message
 * @return {Error}
 */
function thrownByBrowser(name, message) {
	return Object.assign(new Error(message), { name })
}

describe('a model too large for the browser', () => {
	const MEMORY = 'Not enough memory to load this file. Please try a smaller file or close other applications.'

	it.each([
		['Firefox, a string or array past its limit', 'InternalError', 'allocation size overflow'],
		['Firefox or Safari, out of memory', 'InternalError', 'out of memory'],
		['Chromium, an ArrayBuffer it cannot make', 'RangeError', 'Array buffer allocation failed'],
		['Chromium, a string past its limit', 'RangeError', 'Invalid string length'],
		['WebAssembly memory', 'RangeError', 'WebAssembly.Memory.grow(): could not allocate memory'],
		['an emscripten module', 'RuntimeError', 'Aborted(OOM)'],
	])('is said to be too large, not an unexpected error: %s', (_browser, name, message) => {
		const state = createErrorState(thrownByBrowser(name, message))

		expect(state.type).toBe(ERROR_TYPES.MEMORY)
		expect(state.message).toBe(MEMORY)
		expect(state.details).toBe(message)
		expect(state.suggestions).toEqual(['Close other browser tabs', 'Try a smaller file', 'Restart your browser'])
		expect(state.canRetry).toBe(true)
	})

	it('is said to be too large when the browser throws only the words: Firefox\'s "out of memory"', () => {
		const state = createErrorState('out of memory')

		expect(state.type).toBe(ERROR_TYPES.MEMORY)
		expect(state.details).toBe('out of memory')
		expect(unreadable('STL', 'out of memory').type).toBe(ERROR_TYPES.MEMORY)
		expect(toastMessage('out of memory')).toBe(MEMORY)
	})

	it.each([
		['web-ifc, whose message is a list', Object.assign(new Error(), { message: ['IFC_ERROR', 'std::bad_alloc'] })],
		['a C++ library\'s bad_alloc', thrownByBrowser('Error', 'std::bad_alloc')],
		['an emscripten module that cannot grow', thrownByBrowser('RuntimeError', 'Cannot enlarge memory arrays to size 2147483648 bytes')],
	])('is said to be too large: %s', (_kind, error) => {
		expect(createErrorState(error).type).toBe(ERROR_TYPES.MEMORY)
	})

	it('is found under what a loader wrapped it in', () => {
		const state = createErrorState(new Error('GLB conversion failed', { cause: thrownByBrowser('InternalError', 'allocation size overflow') }))

		expect(state.type).toBe(ERROR_TYPES.MEMORY)
	})

	it('is not said to be a damaged file, or one with no geometry', () => {
		const tooLarge = thrownByBrowser('RangeError', 'Invalid string length')

		expect(unreadable('GLB', tooLarge)).toMatchObject({ type: ERROR_TYPES.MEMORY, message: MEMORY, cause: tooLarge })
		expect(noGeometry('PLY', tooLarge)).toMatchObject({ type: ERROR_TYPES.MEMORY, message: MEMORY })
	})

	it('is said so in the standalone viewer\'s toast', () => {
		expect(toastMessage(thrownByBrowser('InternalError', 'allocation size overflow'))).toBe(MEMORY)
	})

	it.each([
		['a damaged header\'s count', 'RangeError', 'Invalid typed array length: 4294967295'],
		['a negative count', 'RangeError', 'Invalid array length'],
		['a model\'s own words', 'Error', 'Memory card material not found'],
		['a companion file\'s name', 'Error', 'THREE.GLTFLoader: Failed to load buffer "OOM.bin".'],
	])('leaves other errors as they were: %s', (_kind, name, message) => {
		const state = createErrorState(thrownByBrowser(name, message))

		expect(state.type).toBe(ERROR_TYPES.UNKNOWN)
		expect(unreadable('STL', thrownByBrowser(name, message)).type).toBe(ERROR_TYPES.PARSING)
	})
})
