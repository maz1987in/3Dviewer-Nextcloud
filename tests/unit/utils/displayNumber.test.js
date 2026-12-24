/**
 * Numbers and dates by the region set in Nextcloud. A German reader takes "250.000 mm" for
 * two hundred and fifty thousand: every number shown has to use the reader's separators.
 */
import { setLocale } from '@nextcloud/l10n'
import { displayCount, displayDate, displayLength, displayNumber, displayPoint, readerLocale } from '../../../src/utils/displayNumber.js'
import { formatAngle, useMeasurement } from '../../../src/composables/useMeasurement.js'
import { formatLength } from '../../../src/utils/sourceUnits.js'

afterEach(() => setLocale('en'))

describe('in German', () => {
	beforeEach(() => setLocale('de_DE'))

	it('writes a measured distance and angle with a decimal comma', () => {
		const measurement = useMeasurement()
		expect(measurement.convertDistance(250).formatted).toBe('250,000 mm')
		expect(measurement.convertDistance(1234.5).formatted).toBe('1234,500 mm')
		expect(formatAngle(37.5).formatted).toBe('37,50°')
	})

	it.each([
		['0.800', '0,800'],
		['0.000400', '0,000400'],
		['-1.50', '-1,50'],
		['1.20e+6', '1,20e+6'],
		['3.00e-10', '3,00e-10'],
		[12.4, '12,4'],
		['80', '80'],
		['—', '—'],
		['NaN', 'NaN'],
	])('%s is %s', (written, shown) => {
		expect(displayNumber(written)).toBe(shown)
	})

	it('groups a count by thousands', () => {
		expect(displayCount(172800)).toBe('172.800')
		expect(displayCount(1235.46, 1)).toBe('1.235,5')
	})

	it('keeps coordinates apart from their decimal commas', () => {
		expect(displayPoint({ x: -5, y: 0, z: 5.125 })).toBe('(-5,00; 0,00; 5,13)')
	})

	it('writes a date the German way', () => {
		expect(displayDate(Date.UTC(2026, 11, 3, 12))).toBe('3.12.2026')
	})
})

// Arabic-Indic digits joined by "×" or a comma make one right-to-left run: 10 × 20 × 30 reads
// 30 × 20 × 10 on a page that runs left to right
describe.each(['ar_OM', 'ar_SA', 'ar_EG', 'fa_IR', 'bn_BD', 'mr_IN'])('in the region %s', (locale) => {
	beforeEach(() => setLocale(locale))
	const visible = (text) => text.replace(/[\u061c\u200e\u200f]/g, '').replace('\u2212', '-')

	it('keeps to the digits 0-9, so that numbers in a row keep their order', () => {
		expect(visible(displayPoint({ x: -4, y: 3, z: 8 }))).toBe('(-4.00, 3.00, 8.00)')
		expect(displayNumber('9.38e+6')).toBe('9.38e+6')
		expect(displayLength(10)).toBe(formatLength(10))
		expect(displayCount(36)).toBe('36')
	})
})

it('leaves English as it was', () => {
	for (const value of [0, 0.0004, 0.05, 1.8, 999.9994, 1800, 1e-12, -2.345]) {
		expect(displayLength(value)).toBe(formatLength(value))
		expect(displayLength(value, 2)).toBe(formatLength(value, 2))
	}
	expect(displayPoint({ x: -5, y: 0, z: 5 })).toBe('(-5.00, 0.00, 5.00)')
	expect(displayCount(1204)).toBe('1,204')
})

it('falls back to the browser’s locale for one it cannot read', () => {
	setLocale('ca@valencia')
	expect(readerLocale()).toBeUndefined()
	expect(displayNumber('1')).toBe('1')
})
