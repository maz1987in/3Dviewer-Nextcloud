/**
 * Standardized error handling utilities for the 3D viewer
 */

// eslint-disable-next-line n/no-extraneous-import -- Provided by @nextcloud/vue transitive dependency
import { translate as t } from '@nextcloud/l10n'

/**
 * Error types for consistent error categorization
 */
export const ERROR_TYPES = {
	NETWORK: 'network',
	FORMAT: 'format',
	PARSING: 'parsing',
	MEMORY: 'memory',
	PERMISSION: 'permission',
	VALIDATION: 'validation',
	// The file holds nothing to draw
	EMPTY: 'empty',
	// The file is not there (a 404 for the model itself)
	NOT_FOUND: 'not-found',
	// The browser can't start 3D graphics (WebGL), whatever the file
	GRAPHICS: 'graphics',
	UNKNOWN: 'unknown',
}

/**
 * Error severity levels
 */
export const ERROR_SEVERITY = {
	LOW: 'low',
	MEDIUM: 'medium',
	HIGH: 'high',
	CRITICAL: 'critical',
}

// Why a model did not open, as the loaders say it. Each error carries the type that picks the
// error box's headline and suggestions, a message in the viewer's language, and the loader's
// own English text as its cause, which the console and logs keep. They live here, in a chunk
// the loaders already share, rather than in one of their own.

/**
 * @param {string} type - One of ERROR_TYPES
 * @param {string} message - What to tell the person, already translated
 * @param {Error|string} [cause] - What went wrong, in the loader's words
 * @return {Error}
 */
export function modelError(type, message, cause) {
	const error = cause === undefined
		? new Error(message)
		: new Error(message, { cause: typeof cause === 'string' ? new Error(cause) : cause })
	error.type = type
	return error
}

/**
 * @param {unknown} error - What was thrown
 * @return {boolean} Whether it is one of the errors above, already worded for the person
 */
export function isModelError(error) {
	return Object.values(ERROR_TYPES).includes(error?.type)
}

// What browsers throw when they cannot make room: Firefox and Safari ("allocation size
// overflow", "out of memory"), Chromium ("Array buffer allocation failed", "Invalid string
// length"), WebAssembly memory, an emscripten module's abort and a C++ library's bad_alloc.
// Not "Invalid typed array length": a damaged header's huge or negative count throws that
// too. Not a bare "OOM", which a file can be named
const OUT_OF_MEMORY = /allocation size overflow|out of memory|array buffer allocation failed|invalid string length|could not allocate memory|aborted\(oom\)|cannot enlarge memory|bad_alloc/i

/**
 * @param {unknown} error - What was thrown: an Error, or Firefox's bare "out of memory"
 * @return {string} Its words; web-ifc gives its message as a list
 */
function wordsOf(error) {
	const message = typeof error === 'string' ? error : error?.message
	return Array.isArray(message) ? message.join(' ') : (typeof message === 'string' ? message : '')
}

/**
 * @param {unknown} error - What was thrown
 * @return {boolean} Whether it, or what it was wrapped around, is the browser running out of room
 */
export function outOfMemory(error) {
	for (let at = error, depth = 0; at && depth < 8; at = at.cause, depth++) {
		if (OUT_OF_MEMORY.test(wordsOf(at))) {
			return true
		}
	}
	return false
}

/**
 * The model is more than the browser can hold.
 *
 * @param {Error} cause - What the browser threw
 * @return {Error}
 */
export function tooLarge(cause) {
	return modelError(ERROR_TYPES.MEMORY, createUserFriendlyMessage({ type: ERROR_TYPES.MEMORY }), cause)
}

/**
 * The type an error is worded by: its own, or MEMORY for a browser's out-of-room error.
 *
 * @param {unknown} error - What was thrown
 * @return {string|undefined} One of ERROR_TYPES, or what the error carries
 */
function kindOf(error) {
	if (isModelError(error)) {
		return error.type
	}
	return outOfMemory(error) ? ERROR_TYPES.MEMORY : error?.type
}

// Kinds that the same file meets again however often it is tried, and a browser that can't
// draw at all, which loading the model again does not change
const NO_RETRY = new Set([ERROR_TYPES.EMPTY, ERROR_TYPES.NOT_FOUND, ERROR_TYPES.FORMAT, ERROR_TYPES.PARSING, ERROR_TYPES.PERMISSION, ERROR_TYPES.GRAPHICS])

/**
 * The file holds nothing to draw.
 *
 * @param {string} format - The format's name, as people know it: STL, OFF, G-code
 * @param {Error|string} [cause] - What went wrong, in the loader's words
 * @return {Error}
 */
export function noGeometry(format, cause) {
	if (outOfMemory(cause)) {
		return tooLarge(cause)
	}
	return modelError(ERROR_TYPES.EMPTY, t('threedviewer', 'No geometry was found in this {format} file.', { format }), cause)
}

/**
 * A drawing has nothing but sheets laid out for printing, and none of them can be shown.
 *
 * @param {number} count - How many
 * @return {Error}
 */
export function onlySheets(count) {
	return modelError(
		ERROR_TYPES.EMPTY,
		t('threedviewer', 'This drawing has no model to show, only sheets laid out for printing, which can\'t be shown here.'),
		`Only sheets laid out for printing, which can't be shown (${count})`,
	)
}

/**
 * The file is not what its name says, or breaks part-way.
 *
 * @param {string} format - The format's name, as people know it
 * @param {Error|string} [cause] - What went wrong, in the loader's words
 * @return {Error}
 */
export function unreadable(format, cause) {
	if (outOfMemory(cause)) {
		return tooLarge(cause)
	}
	return modelError(ERROR_TYPES.PARSING, t('threedviewer', 'This {format} file couldn\'t be read. It may be damaged or incomplete.', { format }), cause)
}

/**
 * The browser could not start 3D graphics: creating the WebGL renderer failed.
 *
 * @param {Error} cause - What three.js threw
 * @return {Error}
 */
export function graphicsError(cause) {
	return modelError(ERROR_TYPES.GRAPHICS, t('threedviewer', '3D graphics (WebGL) are turned off or not available in this browser.'), cause)
}

/**
 * The model's own download did not succeed.
 *
 * @param {number} status - The HTTP status
 * @param {string} serverMessage - What the server said, or the status in words
 * @return {Error} A typed error for a status a person can act on; otherwise the server's words
 */
export function downloadError(status, serverMessage) {
	switch (status) {
	case 404:
		return modelError(ERROR_TYPES.NOT_FOUND, t('threedviewer', 'This file could not be found.'), serverMessage)
	case 403:
		return modelError(ERROR_TYPES.PERMISSION, t('threedviewer', 'You do not have permission to access this file.'), serverMessage)
	case 401:
		return modelError(ERROR_TYPES.PERMISSION, t('threedviewer', 'Authentication required. Please log in again.'), serverMessage)
	default:
		return new Error(serverMessage)
	}
}

/**
 * Create a standardized loader error
 * @param {string} loaderName - Name of the loader
 * @param {Error} originalError - Original error object
 * @param {string} errorType - Type of error
 * @param {object} context - Additional context
 * @return {Error} Standardized error
 */
export function createLoaderError(loaderName, originalError, errorType = ERROR_TYPES.UNKNOWN, context = {}) {
	const error = new Error(`[${loaderName}] ${originalError.message}`)
	error.name = `${loaderName}Error`
	error.type = errorType
	error.loaderName = loaderName
	error.originalError = originalError
	error.context = context
	error.timestamp = new Date().toISOString()

	return error
}

/**
 * Log error with consistent formatting
 * @param {string} component - Component name
 * @param {string} message - Error message
 * @param {Error} error - Error object
 * @param {string} level - Log level (log, warn, error)
 */
export function logError(component, message, error, level = 'error') {
	const timestamp = new Date().toISOString()
	const errorInfo = {
		component,
		message,
		error: error?.message || error || 'Unknown error',
		stack: error?.stack || '',
		timestamp,
	}

	if (error?.type) {
		errorInfo.type = error.type
	}
	if (error?.loaderName) {
		errorInfo.loaderName = error.loaderName
	}

	// Log to console for debugging
	const logPrefix = `[${component}] ${message}`

	switch (level) {
	case 'warn':
		console.warn(logPrefix, errorInfo)
		break
	case 'info':
		console.info(logPrefix, errorInfo)
		break
	case 'log':
		console.log(logPrefix, errorInfo)
		break
	case 'error':
	default:
		console.error(logPrefix, errorInfo)
		break
	}
}

/**
 * Handle loader errors with consistent processing
 * @param {string} loaderName - Name of the loader
 * @param {Error} error - Error to handle
 * @param {object} context - Additional context
 * @return {Error} Processed error
 */
export function handleLoaderError(loaderName, error, context = {}) {
	let errorType = ERROR_TYPES.UNKNOWN
	let severity = ERROR_SEVERITY.MEDIUM

	// Categorize error based on message content
	if (error?.message?.includes('network') || error?.message?.includes('fetch')) {
		errorType = ERROR_TYPES.NETWORK
		severity = ERROR_SEVERITY.HIGH
	} else if (error?.message?.includes('format') || error?.message?.includes('unsupported')) {
		errorType = ERROR_TYPES.FORMAT
		severity = ERROR_SEVERITY.MEDIUM
	} else if (error?.message?.includes('parse') || error?.message?.includes('syntax')) {
		errorType = ERROR_TYPES.PARSING
		severity = ERROR_SEVERITY.HIGH
	} else if (error?.message?.includes('memory') || error?.message?.includes('allocation')) {
		errorType = ERROR_TYPES.MEMORY
		severity = ERROR_SEVERITY.CRITICAL
	} else if (error?.message?.includes('permission') || error?.message?.includes('unauthorized')) {
		errorType = ERROR_TYPES.PERMISSION
		severity = ERROR_SEVERITY.HIGH
	} else if (error?.message?.includes('validation') || error?.message?.includes('invalid')) {
		errorType = ERROR_TYPES.VALIDATION
		severity = ERROR_SEVERITY.MEDIUM
	}

	const processedError = createLoaderError(loaderName, error, errorType, context)
	processedError.severity = severity

	logError(loaderName, 'Error occurred', processedError)

	return processedError
}

/**
 * Create user-friendly error message
 * @param {Error} error - Error object
 * @return {string} User-friendly message
 */
export function createUserFriendlyMessage(error) {
	const messages = {
		[ERROR_TYPES.NETWORK]: t('threedviewer', 'Network connection failed. Please check your internet connection and try again.'),
		[ERROR_TYPES.FORMAT]: t('threedviewer', 'This file format is not supported. Please try a different file.'),
		[ERROR_TYPES.PARSING]: t('threedviewer', 'The file could not be parsed. The file may be corrupted or in an unsupported format.'),
		[ERROR_TYPES.MEMORY]: t('threedviewer', 'Not enough memory to load this file. Please try a smaller file or close other applications.'),
		[ERROR_TYPES.PERMISSION]: t('threedviewer', 'You do not have permission to access this file.'),
		[ERROR_TYPES.VALIDATION]: t('threedviewer', 'The file is invalid or corrupted.'),
		[ERROR_TYPES.EMPTY]: t('threedviewer', 'This file has no model to show.'),
		[ERROR_TYPES.NOT_FOUND]: t('threedviewer', 'This file could not be found.'),
		[ERROR_TYPES.GRAPHICS]: t('threedviewer', 'This browser could not start 3D graphics.'),
		[ERROR_TYPES.UNKNOWN]: t('threedviewer', 'An unexpected error occurred. Please try again.'),
	}

	return messages[error?.type] || messages[ERROR_TYPES.UNKNOWN]
}

/**
 * Create error suggestions based on error type
 * @param {Error} error - Error object
 * @return {string[]} Array of suggestions
 */
export function createErrorSuggestions(error) {
	const suggestions = {
		[ERROR_TYPES.NETWORK]: [
			t('threedviewer', 'Check your internet connection'),
			t('threedviewer', 'Try refreshing the page'),
			t('threedviewer', 'Check if the file server is accessible'),
		],
		[ERROR_TYPES.FORMAT]: [
			t('threedviewer', 'Try converting the file to a supported format'),
			t('threedviewer', 'Check if the file extension is correct'),
			t('threedviewer', 'Verify the file is not corrupted'),
		],
		[ERROR_TYPES.PARSING]: [
			t('threedviewer', 'Try opening the file in another 3D application'),
			t('threedviewer', 'Check if the file is complete'),
			t('threedviewer', 'Try re-exporting the file from the original application'),
		],
		[ERROR_TYPES.MEMORY]: [
			t('threedviewer', 'Close other browser tabs'),
			t('threedviewer', 'Try a smaller file'),
			t('threedviewer', 'Restart your browser'),
		],
		[ERROR_TYPES.PERMISSION]: [
			t('threedviewer', 'Check if you have access to the file'),
			t('threedviewer', 'Contact the file owner for permission'),
			t('threedviewer', 'Try logging in again'),
		],
		[ERROR_TYPES.VALIDATION]: [
			t('threedviewer', 'Check if the file is complete'),
			t('threedviewer', 'Verify the file format'),
			t('threedviewer', 'Try re-uploading the file'),
		],
		[ERROR_TYPES.EMPTY]: [
			t('threedviewer', 'Check that the model was saved with its geometry'),
			t('threedviewer', 'Try re-exporting the file from the original application'),
			t('threedviewer', 'Try opening the file in another 3D application'),
		],
		[ERROR_TYPES.NOT_FOUND]: [
			t('threedviewer', 'Reload the page: the file may have been moved or deleted'),
			t('threedviewer', 'Ask its owner whether it is still shared with you'),
		],
		[ERROR_TYPES.GRAPHICS]: [
			t('threedviewer', 'Turn on hardware acceleration in the browser\'s settings'),
			t('threedviewer', 'Try another browser'),
			t('threedviewer', 'Restart the browser'),
		],
		[ERROR_TYPES.UNKNOWN]: [
			t('threedviewer', 'Try refreshing the page'),
			t('threedviewer', 'Check the browser console for more details'),
			t('threedviewer', 'Contact support if the problem persists'),
		],
	}

	return suggestions[error?.type] || suggestions[ERROR_TYPES.UNKNOWN]
}

/**
 * What the toast says for a model that did not open. A typed error already says it in the
 * viewer's language; anything else is worded from the English words in its message.
 *
 * @param {Error|string|null} error - What failed
 * @return {string} The toast's message
 */
export function toastMessage(error) {
	const message = error?.message || error || 'Unknown error occurred'
	if (error?.type || typeof message !== 'string') {
		return message
	}
	if (outOfMemory(error)) {
		return createUserFriendlyMessage({ type: ERROR_TYPES.MEMORY })
	}
	if (message.includes('404') || message.includes('not found') || message.includes('File not found')) {
		return t('threedviewer', 'File not found. The file may have been deleted, moved, or you may not have access to it.')
	}
	if (message.includes('403') || message.includes('Access denied') || message.includes('permission')) {
		return t('threedviewer', 'Access denied. You may not have permission to access this file.')
	}
	if (message.includes('401') || message.includes('authentication') || message.includes('not authenticated')) {
		return t('threedviewer', 'Authentication required. Please log in again.')
	}
	if (message.includes('Failed to fetch') || message.includes('network') || message.includes('NetworkError')) {
		return t('threedviewer', 'Network error. Please check your connection and try again.')
	}
	if (message.includes('Unsupported') || message.includes('unsupported file')) {
		return t('threedviewer', 'Unsupported file format. Please try a different file.')
	}
	return message
}

/**
 * Create comprehensive error state for UI display
 * @param {Error} error - Error object
 * @param {object} context - Additional context
 * @return {object} Error state object
 */
export function createErrorState(error, context = {}) {
	const type = kindOf(error)
	const message = createUserFriendlyMessage({ type })
	const details = wordsOf(error) || 'Unknown error'
	return {
		type: type || ERROR_TYPES.UNKNOWN,
		message,
		// Details that only repeat the headline say nothing more
		details: details === message ? null : details,
		suggestions: createErrorSuggestions({ type }),
		severity: error?.severity || ERROR_SEVERITY.MEDIUM,
		canRetry: !NO_RETRY.has(type),
		timestamp: error?.timestamp || new Date().toISOString(),
		context,
	}
}

/**
 * Retry error handler with exponential backoff
 * @param {Function} operation - Operation to retry
 * @param {number} maxRetries - Maximum number of retries
 * @param {number} baseDelay - Base delay in milliseconds
 * @return {Promise} Promise that resolves with operation result
 */
export async function retryWithBackoff(operation, maxRetries = 3, baseDelay = 1000) {
	let lastError

	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		try {
			return await operation()
		} catch (error) {
			lastError = error

			if (attempt === maxRetries) {
				throw error
			}

			const delay = baseDelay * Math.pow(2, attempt)
			await new Promise(resolve => setTimeout(resolve, delay))
		}
	}

	throw lastError
}

/**
 * Error boundary for async operations
 * @param {Function} operation - Async operation to wrap
 * @param {string} context - Context for error logging
 * @return {Promise} Promise that resolves with operation result or rejects with processed error
 */
export async function withErrorBoundary(operation, context = 'Unknown') {
	try {
		return await operation()
	} catch (error) {
		const processedError = handleLoaderError(context, error)
		throw processedError
	}
}
