/**
 * A model that opens without some of its parts says so, and how many: a FreeCAD assembly
 * whose components are in other files looked complete.
 */

import { leftOutToast } from '../../../src/utils/leftOutToast.js'

it('is none when everything was drawn', () => {
	expect(leftOutToast(undefined)).toBeNull()
	expect(leftOutToast({})).toBeNull()
})

it('counts the parts that are in other files', () => {
	expect(leftOutToast({ inOtherFiles: 1 })).toEqual({
		type: 'warning',
		title: 'Model loaded with warnings',
		message: '1 part is in another file and is not shown',
		timeout: 8000,
	})
	expect(leftOutToast({ inOtherFiles: 5 }).message).toBe('5 parts are in other files and are not shown')
})
