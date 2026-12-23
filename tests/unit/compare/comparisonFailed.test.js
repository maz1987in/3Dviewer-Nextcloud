/**
 * What is said when the file picked to compare with could not be opened: its name, and why
 * when that is known in words meant for a person.
 */
import { comparisonFailed } from '../../../src/compare/comparisonFailed.js'
import { downloadError, unreadable } from '../../../src/utils/error-handler.js'

test('names the file, not its folder', () => {
	expect(comparisonFailed('/models/old/part.glb', new Error('Failed to load file: 500'))).toEqual({
		type: 'error',
		title: 'Couldn\'t open part.glb to compare',
		message: undefined,
		timeout: 8000,
	})
})

test('says why, when the download or the loader said it for a person', () => {
	expect(comparisonFailed('/a.stl', downloadError(403, 'Failed to load file: 403')).message).toBe('You do not have permission to access this file.')
	expect(comparisonFailed('/a.stl', downloadError(404, 'Failed to load file: 404')).message).toBe('This file could not be found.')
	expect(comparisonFailed('/a.stl', unreadable('STL')).message).toBe('This STL file couldn\'t be read. It may be damaged or incomplete.')
	expect(comparisonFailed('/a.stl', new RangeError('Array buffer allocation failed')).message).toMatch(/^Not enough memory/)
})

test('keeps a loader\'s own English to the log', () => {
	const error = Object.assign(new Error('[PLYLoader] Unexpected token'), { type: 'parsing', loaderName: 'PLYLoader' })
	expect(comparisonFailed('/a.ply', error).message).toBeUndefined()
	expect(comparisonFailed('/a.ply', undefined).message).toBeUndefined()
})
