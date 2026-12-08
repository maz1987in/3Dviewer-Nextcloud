/**
 * A model that names more files than the viewer fetches for one opens without the rest, and
 * says so: not that they could not be found, which sent people looking for files that were
 * there all along.
 */

import { skippedFilesToast } from '../../../src/utils/skippedFilesToast.js'

describe('the notice for files the viewer did not look for', () => {
	it('is none when nothing was skipped', () => {
		expect(skippedFilesToast([])).toBeNull()
		expect(skippedFilesToast(undefined)).toBeNull()
	})

	it('says one file was left out, and why', () => {
		expect(skippedFilesToast(['./t256.png'])).toEqual({
			type: 'warning',
			title: 'Model loaded with warnings',
			message: 'The model uses more files than the viewer opens for one model; at least 1 was not loaded',
			timeout: 8000,
		})
	})

	it('counts several', () => {
		expect(skippedFilesToast(['a.png', 'b.png', 'c.png']).message)
			.toBe('The model uses more files than the viewer opens for one model; at least 3 were not loaded')
	})
})
