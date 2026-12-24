/** Where the sign in VR breaks its lines, for languages with spaces and without. */
import { wrap } from '../../../src/xr/vrSign.js'

const measure = (text) => text.length * 10

describe('wrap', () => {
	it('keeps a line that fits', () => {
		expect(wrap('Press B or Y', 120, measure)).toEqual(['Press B or Y'])
	})

	it('breaks between words', () => {
		expect(wrap('Press B or Y to leave VR.', 120, measure)).toEqual(['Press B or Y', 'to leave VR.'])
	})

	it('breaks after a full-width stop where there are no spaces', () => {
		expect(wrap('左摇杆：移动。右摇杆：转向。', 90, measure)).toEqual(['左摇杆：移动。', '右摇杆：转向。'])
	})

	it('breaks inside what is longer than a line', () => {
		expect(wrap('実寸で表示しています。', 60, measure)).toEqual(['実寸で表示し', 'ています。'])
	})
})
